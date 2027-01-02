package model

import "gorm.io/gorm"

const (
	StatusDisabled int8 = 0
	StatusEnabled  int8 = 1

	EffectAllow = "allow"
	EffectDeny  = "deny"

	LogicAND = "AND"
	LogicOR  = "OR"
)

// Tenant 租户表（顶层隔离单位，不嵌入 TenantModel）。
type Tenant struct {
	BaseModel
	Name   string `gorm:"size:100;not null" json:"name"`
	Code   string `gorm:"size:64;not null;uniqueIndex" json:"code"`
	Status int8   `gorm:"not null;default:1" json:"status"`
}

// User 主体表（Subject PIP）：用结构化主体属性 + 可扩展 JSONB 属性取代 RBAC 角色爆炸。
type User struct {
	BaseModel
	TenantID     uint64  `gorm:"not null;index;uniqueIndex:idx_tenant_username" json:"tenant_id"`
	Username     string  `gorm:"size:64;not null;uniqueIndex:idx_tenant_username" json:"username"`
	PasswordHash string  `gorm:"size:255;not null" json:"-"`
	Nickname     string  `gorm:"size:64" json:"nickname"`
	Email        string  `gorm:"size:128;index" json:"email"`
	Status       int8    `gorm:"not null;default:1" json:"status"`
	Department   string  `gorm:"size:64;not null;default:'general';index" json:"department"`       // finance | sales | engineering | security | general
	Region       string  `gorm:"size:32;not null;default:'east';index" json:"region"`              // east | south | north | all
	Level        int     `gorm:"not null;default:1" json:"level"`                                  // 0:实习 1:初级 2:中级 3:高级 4:总监 5:管理员
	Clearance    string  `gorm:"size:32;not null;default:'internal'" json:"clearance"`             // public | internal | confidential | secret
	IsAdmin      bool    `gorm:"not null;default:false" json:"is_admin"`                           // 租户安全管理员标识
	MFAEnabled   bool    `gorm:"not null;default:false" json:"mfa_enabled"`                        // 是否启用 MFA
	Attributes   JSONMap `gorm:"type:jsonb;not null;default:'{}'" json:"attributes"`               // 可扩展自定义主体属性
}

// ToSubjectMap 将用户模型转为 PDP 可直接评估的 Subject 属性字典。
func (u *User) ToSubjectMap() map[string]any {
	m := make(map[string]any, len(u.Attributes)+10)
	for k, v := range u.Attributes {
		m[k] = v
	}
	m["id"] = u.ID
	m["tenant_id"] = u.TenantID
	m["username"] = u.Username
	m["department"] = u.Department
	m["region"] = u.Region
	m["level"] = u.Level
	m["clearance"] = u.Clearance
	m["is_admin"] = u.IsAdmin
	m["mfa_enabled"] = u.MFAEnabled
	return m
}

// Policy ABAC 策略表（PAP 策略管理点）：声明式规则 + 显式拒绝优先（deny-overrides）。
type Policy struct {
	TenantModel
	Code           string           `gorm:"size:100;not null;uniqueIndex:idx_tenant_policy_code" json:"code"`
	Name           string           `gorm:"size:128;not null" json:"name"`
	Description    string           `gorm:"size:500" json:"description"`
	Effect         string           `gorm:"size:16;not null;default:'allow'" json:"effect"` // allow | deny
	Priority       int              `gorm:"not null;default:50;index" json:"priority"`      // 数值越大优先级越高
	ResourceType   string           `gorm:"size:64;not null;index" json:"resource_type"`    // document | policy | user | simulator | *
	Actions        StringSlice      `gorm:"type:jsonb;not null;default:'[]'" json:"actions"`
	ConditionLogic string           `gorm:"size:8;not null;default:'AND'" json:"condition_logic"` // AND | OR
	Conditions     PolicyConditions `gorm:"type:jsonb;not null;default:'[]'" json:"conditions"`
	Enabled        bool             `gorm:"not null;default:true;index" json:"enabled"`
}

// Document 受控业务单据示例表（Resource PIP）：演示跨区域、跨部门、金额阈值、密级、所有权与环境策略。
type Document struct {
	TenantModel
	Title          string  `gorm:"size:200;not null" json:"title"`
	DocType        string  `gorm:"size:32;not null;default:'expense';index" json:"doc_type"`           // expense | contract | report
	Department     string  `gorm:"size:64;not null;default:'general';index" json:"department"`         // finance | sales | engineering | general
	Region         string  `gorm:"size:32;not null;default:'east';index" json:"region"`                // east | south | north | all
	Classification string  `gorm:"size:32;not null;default:'internal';index" json:"classification"`    // public | internal | confidential | secret
	Amount         float64 `gorm:"not null;default:0" json:"amount"`                                   // 金额（元），用于数值比较规则
	Status         string  `gorm:"size:32;not null;default:'pending';index" json:"status"`             // draft | pending | approved | rejected
	OwnerID        uint64  `gorm:"not null;index" json:"owner_id"`                                     // 创建者用户 ID
	OwnerName      string  `gorm:"size:64" json:"owner_name"`                                          // 创建者展示名
	Content        string  `gorm:"type:text" json:"content"`                                           // 单据内容摘要
	Attributes     JSONMap `gorm:"type:jsonb;not null;default:'{}'" json:"attributes"`                 // 可扩展资源属性
}

// ToResourceMap 将业务单据转为 PDP 可直接评估的 Resource 属性字典。
func (d *Document) ToResourceMap() map[string]any {
	m := make(map[string]any, len(d.Attributes)+10)
	for k, v := range d.Attributes {
		m[k] = v
	}
	m["id"] = d.ID
	m["tenant_id"] = d.TenantID
	m["type"] = d.DocType
	m["doc_type"] = d.DocType
	m["department"] = d.Department
	m["region"] = d.Region
	m["classification"] = d.Classification
	m["amount"] = d.Amount
	m["status"] = d.Status
	m["owner_id"] = d.OwnerID
	return m
}

// AutoMigrate 自动迁移核心 ABAC 表结构。
func AutoMigrate(db *gorm.DB) error {
	return db.AutoMigrate(
		&Tenant{},
		&User{},
		&Policy{},
		&Document{},
	)
}
