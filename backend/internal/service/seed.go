package service

import (
	"errors"
	"log"

	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"

	"tinyabac/internal/model"
)

// Seed 幂等初始化默认租户（default：7 类典型属性主体 + 14 条经典 ABAC 策略 + 9 份多维业务单据）
// 与示例租户（acme：多租户隔离验证）。
func Seed(db *gorm.DB) error {
	if err := seedDefaultTenant(db); err != nil {
		return err
	}
	return seedAcmeTenant(db)
}

func seedDefaultTenant(db *gorm.DB) error {
	var tenant model.Tenant
	err := db.Where("code = ?", "default").First(&tenant).Error
	if err == nil {
		return nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}

	return db.Transaction(func(tx *gorm.DB) error {
		tenant = model.Tenant{
			Name:   "星云科技（默认租户）",
			Code:   "default",
			Status: model.StatusEnabled,
		}
		if err := tx.Create(&tenant).Error; err != nil {
			return err
		}

		// 1. 种子主体（Subject PIP）：直接通过多维属性建模，零组合角色爆炸
		seedUsers := []struct {
			username   string
			password   string
			nickname   string
			email      string
			department string
			region     string
			level      int
			clearance  string
			isAdmin    bool
			mfaEnabled bool
			attrs      model.JSONMap
		}{
			{
				username: "admin", password: "admin123", nickname: "安全管理员", email: "admin@nebula.test",
				department: "security", region: "all", level: 5, clearance: "secret", isAdmin: true, mfaEnabled: true,
				attrs: model.JSONMap{"title": "安全架构师", "cost_center": "HQ-SEC"},
			},
			{
				username: "east_fin_jr", password: "demo123", nickname: "林小悦（华东·财务·初级）", email: "east.fin.jr@nebula.test",
				department: "finance", region: "east", level: 1, clearance: "internal", isAdmin: false, mfaEnabled: false,
				attrs: model.JSONMap{"title": "初级财务专员", "cost_center": "EAST-FIN"},
			},
			{
				username: "east_fin_sr", password: "demo123", nickname: "陈明轩（华东·财务·高级）", email: "east.fin.sr@nebula.test",
				department: "finance", region: "east", level: 3, clearance: "confidential", isAdmin: false, mfaEnabled: true,
				attrs: model.JSONMap{"title": "高级财务经理", "cost_center": "EAST-FIN"},
			},
			{
				username: "south_sales_sr", password: "demo123", nickname: "周景行（华南·销售·高级）", email: "south.sales.sr@nebula.test",
				department: "sales", region: "south", level: 3, clearance: "confidential", isAdmin: false, mfaEnabled: true,
				attrs: model.JSONMap{"title": "华南大区高级销售", "cost_center": "SOUTH-SLS"},
			},
			{
				username: "north_eng_mid", password: "demo123", nickname: "赵启辰（华北·研发·中级）", email: "north.eng.mid@nebula.test",
				department: "engineering", region: "north", level: 2, clearance: "internal", isAdmin: false, mfaEnabled: true,
				attrs: model.JSONMap{"title": "后端工程师", "cost_center": "NORTH-ENG"},
			},
			{
				username: "hq_director", password: "demo123", nickname: "沈知远（总部·财务总监）", email: "director@nebula.test",
				department: "finance", region: "all", level: 4, clearance: "secret", isAdmin: false, mfaEnabled: true,
				attrs: model.JSONMap{"title": "财务总监", "cost_center": "HQ-FIN"},
			},
			{
				username: "intern", password: "demo123", nickname: "陆安（华东·实习生）", email: "intern@nebula.test",
				department: "sales", region: "east", level: 0, clearance: "public", isAdmin: false, mfaEnabled: false,
				attrs: model.JSONMap{"title": "销售实习生", "cost_center": "EAST-SLS"},
			},
		}

		userMap := make(map[string]model.User, len(seedUsers))
		for _, u := range seedUsers {
			hash, err := bcrypt.GenerateFromPassword([]byte(u.password), bcrypt.DefaultCost)
			if err != nil {
				return err
			}
			user := model.User{
				TenantID:     tenant.ID,
				Username:     u.username,
				PasswordHash: string(hash),
				Nickname:     u.nickname,
				Email:        u.email,
				Status:       model.StatusEnabled,
				Department:   u.department,
				Region:       u.region,
				Level:        u.level,
				Clearance:    u.clearance,
				IsAdmin:      u.isAdmin,
				MFAEnabled:   u.mfaEnabled,
				Attributes:   u.attrs,
			}
			if err := tx.Create(&user).Error; err != nil {
				return err
			}
			userMap[u.username] = user
		}

		// 2. 种子 ABAC 策略（覆盖四维属性、跨属性动态比较、数值阈值、显式拒绝优先）
		policies := []model.Policy{
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Code:           "deny-confidential-external",
				Name:           "禁止外网导出机密或绝密单据",
				Description:    "显式拒绝优先（deny-overrides）：无论职级多高，处于外网环境时一律禁止导出机密/绝密数据。",
				Effect:         model.EffectDeny,
				Priority:       200,
				ResourceType:   "document",
				Actions:        model.StringSlice{"export"},
				ConditionLogic: model.LogicAND,
				Conditions: model.PolicyConditions{
					{Field: "resource.classification", Operator: "in", Value: []string{"confidential", "secret"}},
					{Field: "env.network", Operator: "eq", Value: "external"},
				},
				Enabled: true,
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Code:           "deny-secret-without-mfa",
				Name:           "未通过 MFA 禁止访问绝密单据",
				Description:    "环境属性强校验：访问、审批或导出 secret 密级单据必须完成 MFA 验证。",
				Effect:         model.EffectDeny,
				Priority:       195,
				ResourceType:   "document",
				Actions:        model.StringSlice{"read", "approve", "export"},
				ConditionLogic: model.LogicAND,
				Conditions: model.PolicyConditions{
					{Field: "resource.classification", Operator: "eq", Value: "secret"},
					{Field: "env.mfa_verified", Operator: "eq", Value: false},
				},
				Enabled: true,
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Code:           "deny-approve-after-hours",
				Name:           "非工作时间禁止执行审批",
				Description:    "时间窗环境策略：仅允许在 09:00-18:00 工作时段内审批单据（OR 条件组合演示）。",
				Effect:         model.EffectDeny,
				Priority:       190,
				ResourceType:   "document",
				Actions:        model.StringSlice{"approve"},
				ConditionLogic: model.LogicOR,
				Conditions: model.PolicyConditions{
					{Field: "env.hour", Operator: "lt", Value: 9},
					{Field: "env.hour", Operator: "gt", Value: 18},
				},
				Enabled: true,
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Code:           "allow-admin-all",
				Name:           "安全管理员全量管理权限",
				Description:    "具备 is_admin=true 属性的主体可管理策略、用户与单据（仍受高优先级安全 Deny 策略约束）。",
				Effect:         model.EffectAllow,
				Priority:       100,
				ResourceType:   "*",
				Actions:        model.StringSlice{"*"},
				ConditionLogic: model.LogicAND,
				Conditions: model.PolicyConditions{
					{Field: "subject.is_admin", Operator: "eq", Value: true},
				},
				Enabled: true,
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Code:           "allow-director-finance-full",
				Name:           "财务总监跨大区查看、审批与导出",
				Description:    "总部财务总监（department=finance 且 level>=4）可跨大区审批任意金额财务单据并在内网导出。",
				Effect:         model.EffectAllow,
				Priority:       85,
				ResourceType:   "document",
				Actions:        model.StringSlice{"read", "approve", "export"},
				ConditionLogic: model.LogicAND,
				Conditions: model.PolicyConditions{
					{Field: "subject.department", Operator: "eq", Value: "finance"},
					{Field: "subject.level", Operator: "gte", Value: 4},
					{Field: "resource.department", Operator: "eq", Value: "finance"},
				},
				Enabled: true,
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Code:           "allow-finance-sr-approve",
				Name:           "同大区高级财务审批 <= 50,000 元单据",
				Description:    "跨属性比较：subject.region == resource.region，无需按每个大区建角色。",
				Effect:         model.EffectAllow,
				Priority:       80,
				ResourceType:   "document",
				Actions:        model.StringSlice{"approve"},
				ConditionLogic: model.LogicAND,
				Conditions: model.PolicyConditions{
					{Field: "subject.department", Operator: "eq", Value: "finance"},
					{Field: "subject.region", Operator: "eq", ValueRef: "resource.region"},
					{Field: "subject.level", Operator: "gte", Value: 3},
					{Field: "resource.amount", Operator: "lte", Value: 50000},
				},
				Enabled: true,
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Code:           "allow-finance-jr-approve",
				Name:           "同大区初级财务审批 <= 10,000 元报销单",
				Description:    "金额阈值 + 大区属性 + 单据类型联合判定，精准替代“华东区-财务-初级”这类组合角色。",
				Effect:         model.EffectAllow,
				Priority:       75,
				ResourceType:   "document",
				Actions:        model.StringSlice{"approve"},
				ConditionLogic: model.LogicAND,
				Conditions: model.PolicyConditions{
					{Field: "subject.department", Operator: "eq", Value: "finance"},
					{Field: "subject.region", Operator: "eq", ValueRef: "resource.region"},
					{Field: "subject.level", Operator: "gte", Value: 1},
					{Field: "resource.type", Operator: "eq", Value: "expense"},
					{Field: "resource.amount", Operator: "lte", Value: 10000},
				},
				Enabled: true,
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Code:           "allow-senior-intranet-export",
				Name:           "高级员工内网导出本部门非绝密单据",
				Description:    "组合主体职级、同部门匹配、资源密级与内网环境属性。",
				Effect:         model.EffectAllow,
				Priority:       72,
				ResourceType:   "document",
				Actions:        model.StringSlice{"export"},
				ConditionLogic: model.LogicAND,
				Conditions: model.PolicyConditions{
					{Field: "subject.level", Operator: "gte", Value: 3},
					{Field: "subject.department", Operator: "eq", ValueRef: "resource.department"},
					{Field: "resource.classification", Operator: "in", Value: []string{"public", "internal", "confidential"}},
					{Field: "env.network", Operator: "eq", Value: "intranet"},
				},
				Enabled: true,
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Code:           "allow-owner-draft-manage",
				Name:           "单据创建者可查看、编辑与删除自己的草稿",
				Description:    "资源所有权规则：resource.owner_id == subject.id 且单据仍处于 draft 状态。",
				Effect:         model.EffectAllow,
				Priority:       70,
				ResourceType:   "document",
				Actions:        model.StringSlice{"read", "update", "delete"},
				ConditionLogic: model.LogicAND,
				Conditions: model.PolicyConditions{
					{Field: "resource.owner_id", Operator: "eq", ValueRef: "subject.id"},
					{Field: "resource.status", Operator: "eq", Value: "draft"},
				},
				Enabled: true,
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Code:           "allow-same-region-dept-read",
				Name:           "同大区同部门查看非绝密单据",
				Description:    "一条动态属性策略覆盖全部「大区 × 部门」数据隔离组合。",
				Effect:         model.EffectAllow,
				Priority:       60,
				ResourceType:   "document",
				Actions:        model.StringSlice{"read"},
				ConditionLogic: model.LogicAND,
				Conditions: model.PolicyConditions{
					{Field: "subject.region", Operator: "eq", ValueRef: "resource.region"},
					{Field: "subject.department", Operator: "eq", ValueRef: "resource.department"},
					{Field: "resource.classification", Operator: "in", Value: []string{"public", "internal", "confidential"}},
				},
				Enabled: true,
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Code:           "allow-public-read",
				Name:           "全员可查看公开级别单据",
				Description:    "任意登录员工（含实习生）均可读取 classification=public 的公告与制度。",
				Effect:         model.EffectAllow,
				Priority:       50,
				ResourceType:   "document",
				Actions:        model.StringSlice{"read"},
				ConditionLogic: model.LogicAND,
				Conditions: model.PolicyConditions{
					{Field: "resource.classification", Operator: "eq", Value: "public"},
				},
				Enabled: true,
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Code:           "allow-regular-create-doc",
				Name:           "正式员工可新建业务单据",
				Description:    "职级 >= 1（非实习生）可创建新单据。",
				Effect:         model.EffectAllow,
				Priority:       45,
				ResourceType:   "document",
				Actions:        model.StringSlice{"create"},
				ConditionLogic: model.LogicAND,
				Conditions: model.PolicyConditions{
					{Field: "subject.level", Operator: "gte", Value: 1},
				},
				Enabled: true,
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Code:           "allow-senior-view-policies",
				Name:           "高级员工可只读查看策略中心与使用沙箱",
				Description:    "level >= 3 的业务负责人可透明查看生效策略并使用模拟器排查权限。",
				Effect:         model.EffectAllow,
				Priority:       40,
				ResourceType:   "policy",
				Actions:        model.StringSlice{"read"},
				ConditionLogic: model.LogicAND,
				Conditions: model.PolicyConditions{
					{Field: "subject.level", Operator: "gte", Value: 3},
				},
				Enabled: true,
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Code:           "allow-all-simulator",
				Name:           "全员可使用策略模拟沙箱",
				Description:    "便于开发与业务同学随时做 What-If 策略推演与决策溯源。",
				Effect:         model.EffectAllow,
				Priority:       30,
				ResourceType:   "simulator",
				Actions:        model.StringSlice{"use"},
				ConditionLogic: model.LogicAND,
				Conditions:     model.PolicyConditions{},
				Enabled:        true,
			},
		}

		for i := range policies {
			if err := tx.Create(&policies[i]).Error; err != nil {
				return err
			}
		}

		// 3. 种子业务单据（Resource PIP）：覆盖跨大区/跨部门/金额阶梯/密级/草稿所有权
		docs := []model.Document{
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Title:          "华东区 Q4 差旅报销单 #EXP-2026-001",
				DocType:        "expense",
				Department:     "finance",
				Region:         "east",
				Classification: "internal",
				Amount:         4800,
				Status:         "pending",
				OwnerID:        userMap["east_fin_jr"].ID,
				OwnerName:      userMap["east_fin_jr"].Nickname,
				Content:        "华东区客户拜访高铁票与住宿报销，总额 ¥4,800，处于初级财务审批权限内。",
				Attributes:     model.JSONMap{"fiscal_quarter": "2026-Q4", "project": "EAST-OPS"},
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Title:          "华东区年度云资源采购单 #EXP-2026-019",
				DocType:        "expense",
				Department:     "finance",
				Region:         "east",
				Classification: "confidential",
				Amount:         38000,
				Status:         "pending",
				OwnerID:        userMap["east_fin_sr"].ID,
				OwnerName:      userMap["east_fin_sr"].Nickname,
				Content:        "华东生产集群云资源续费，总额 ¥38,000（需高级财务审批，外网严禁导出）。",
				Attributes:     model.JSONMap{"fiscal_quarter": "2026-Q4", "vendor": "CloudCorp"},
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Title:          "华东区战略并购预付款审批 #EXP-2026-088",
				DocType:        "expense",
				Department:     "finance",
				Region:         "east",
				Classification: "secret",
				Amount:         280000,
				Status:         "pending",
				OwnerID:        userMap["hq_director"].ID,
				OwnerName:      userMap["hq_director"].Nickname,
				Content:        "绝密级并购尽调与预付款方案，总额 ¥280,000（需总监及以上 + MFA 验证）。",
				Attributes:     model.JSONMap{"fiscal_quarter": "2026-Q4", "board_approval": true},
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Title:          "华南区头部客户年度签约合同 #CON-2026-102",
				DocType:        "contract",
				Department:     "sales",
				Region:         "south",
				Classification: "confidential",
				Amount:         65000,
				Status:         "pending",
				OwnerID:        userMap["south_sales_sr"].ID,
				OwnerName:      userMap["south_sales_sr"].Nickname,
				Content:        "华南区大客户 SaaS 年度订阅框架合同（跨大区隔离：华东财务不可见）。",
				Attributes:     model.JSONMap{"customer_tier": "enterprise"},
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Title:          "华南区渠道展会费用草稿 #EXP-2026-115",
				DocType:        "expense",
				Department:     "sales",
				Region:         "south",
				Classification: "internal",
				Amount:         3200,
				Status:         "draft",
				OwnerID:        userMap["south_sales_sr"].ID,
				OwnerName:      userMap["south_sales_sr"].Nickname,
				Content:        "草稿状态单据：仅创建者本人可编辑或删除。",
				Attributes:     model.JSONMap{"event": "ShenzhenTechExpo"},
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Title:          "华北区分布式架构演进白皮书 #RPT-2026-041",
				DocType:        "report",
				Department:     "engineering",
				Region:         "north",
				Classification: "internal",
				Amount:         0,
				Status:         "approved",
				OwnerID:        userMap["north_eng_mid"].ID,
				OwnerName:      userMap["north_eng_mid"].Nickname,
				Content:        "华北研发中心微服务治理与容灾改造技术方案。",
				Attributes:     model.JSONMap{"tech_domain": "platform"},
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Title:          "华北区核心密钥轮换与 KMS 规范 #RPT-2026-099",
				DocType:        "report",
				Department:     "engineering",
				Region:         "north",
				Classification: "secret",
				Amount:         0,
				Status:         "approved",
				OwnerID:        userMap["admin"].ID,
				OwnerName:      userMap["admin"].Nickname,
				Content:        "绝密安全基线文档：未开启 MFA 时即使管理员也会被高优先级 Deny 策略拦截。",
				Attributes:     model.JSONMap{"compliance": "ISO27001"},
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Title:          "2026 全员差旅与报销合规手册（公开）",
				DocType:        "report",
				Department:     "general",
				Region:         "all",
				Classification: "public",
				Amount:         0,
				Status:         "approved",
				OwnerID:        userMap["admin"].ID,
				OwnerName:      userMap["admin"].Nickname,
				Content:        "公开制度文档：包含实习生在内的全员均可查阅。",
				Attributes:     model.JSONMap{"version": "2026.1"},
			},
			{
				TenantModel:    model.TenantModel{TenantID: tenant.ID},
				Title:          "华东区新客报价单草稿（实习生起草）",
				DocType:        "contract",
				Department:     "sales",
				Region:         "east",
				Classification: "internal",
				Amount:         12000,
				Status:         "draft",
				OwnerID:        userMap["intern"].ID,
				OwnerName:      userMap["intern"].Nickname,
				Content:        "演示所有权策略：实习生虽无法新建正式单据，但对自己名下草稿具备编辑与删除权限。",
				Attributes:     model.JSONMap{"source": "inbound"},
			},
		}

		for i := range docs {
			if err := tx.Create(&docs[i]).Error; err != nil {
				return err
			}
		}

		log.Println("seed completed: tenant=default (admin/admin123, east_fin_jr|east_fin_sr|south_sales_sr|north_eng_mid|hq_director|intern / demo123)")
		return nil
	})
}

func seedAcmeTenant(db *gorm.DB) error {
	var tenant model.Tenant
	err := db.Where("code = ?", "acme").First(&tenant).Error
	if err == nil {
		return nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}

	return db.Transaction(func(tx *gorm.DB) error {
		tenant = model.Tenant{Name: "Acme 示例租户", Code: "acme", Status: model.StatusEnabled}
		if err := tx.Create(&tenant).Error; err != nil {
			return err
		}

		hash, err := bcrypt.GenerateFromPassword([]byte("admin123"), bcrypt.DefaultCost)
		if err != nil {
			return err
		}
		user := model.User{
			TenantID:     tenant.ID,
			Username:     "acme_admin",
			PasswordHash: string(hash),
			Nickname:     "Acme 安全管理员",
			Email:        "admin@acme.test",
			Status:       model.StatusEnabled,
			Department:   "security",
			Region:       "all",
			Level:        5,
			Clearance:    "secret",
			IsAdmin:      true,
			MFAEnabled:   true,
			Attributes:   model.JSONMap{"title": "租户管理员"},
		}
		if err := tx.Create(&user).Error; err != nil {
			return err
		}

		policy := model.Policy{
			TenantModel:    model.TenantModel{TenantID: tenant.ID},
			Code:           "acme-allow-admin",
			Name:           "Acme 管理员全量权限",
			Description:    "多租户隔离验证：该策略仅在 acme 租户内生效。",
			Effect:         model.EffectAllow,
			Priority:       100,
			ResourceType:   "*",
			Actions:        model.StringSlice{"*"},
			ConditionLogic: model.LogicAND,
			Conditions: model.PolicyConditions{
				{Field: "subject.is_admin", Operator: "eq", Value: true},
			},
			Enabled: true,
		}
		if err := tx.Create(&policy).Error; err != nil {
			return err
		}

		doc := model.Document{
			TenantModel:    model.TenantModel{TenantID: tenant.ID},
			Title:          "Acme 独立租户年度预算单 #ACME-001",
			DocType:        "expense",
			Department:     "finance",
			Region:         "east",
			Classification: "confidential",
			Amount:         15000,
			Status:         "pending",
			OwnerID:        user.ID,
			OwnerName:      user.Nickname,
			Content:        "用于验证多租户数据隔离：default 租户的管理员也无法看到此单据。",
			Attributes:     model.JSONMap{"tenant_check": true},
		}
		if err := tx.Create(&doc).Error; err != nil {
			return err
		}

		log.Println("seed completed: tenant=acme (acme_admin/admin123)")
		return nil
	})
}
