package service

import (
	"context"
	"errors"
	"strings"

	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"

	"tinyabac/internal/abac"
	"tinyabac/internal/model"
)

var (
	ErrUserNotFound       = errors.New("user not found")
	ErrUsernameExists     = errors.New("username already exists")
	ErrCannotDeleteSelf   = errors.New("cannot delete current login user")
	ErrPolicyNotFound     = errors.New("policy not found")
	ErrPolicyCodeExists   = errors.New("policy code already exists")
	ErrDocumentNotFound   = errors.New("document not found")
)

type ABACService struct {
	db *gorm.DB
}

func NewABACService(db *gorm.DB) *ABACService {
	return &ABACService{db: db}
}

// LoadSubject 实现 middleware.ABACEvaluator，实时从数据库读取启用状态的主体属性。
func (s *ABACService) LoadSubject(ctx context.Context, tenantID, userID uint64) (*model.User, error) {
	var user model.User
	err := s.db.WithContext(ctx).
		Scopes(model.ScopeTenant(tenantID)).
		Where("status = ?", model.StatusEnabled).
		First(&user, userID).Error
	if err != nil {
		return nil, err
	}
	return &user, nil
}

// Evaluate 加载当前租户策略并调用纯 Go PDP 引擎给出可解释决策。
func (s *ABACService) Evaluate(ctx context.Context, tenantID uint64, req abac.Request) (abac.Decision, error) {
	policies, err := s.ListPolicies(ctx, tenantID)
	if err != nil {
		return abac.Decision{}, err
	}
	return abac.Evaluate(policies, req), nil
}

// GetCapabilities 基于当前租户 ABAC 策略动态计算前端导航与模块级能力集合（取代静态 Role-Menu 绑定）。
func (s *ABACService) GetCapabilities(ctx context.Context, tenantID uint64, user *model.User, env map[string]any) ([]string, error) {
	policies, err := s.ListPolicies(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	subject := user.ToSubjectMap()

	checks := []struct {
		cap          string
		resourceType string
		action       string
	}{
		{"document:create", "document", "create"},
		{"policy:read", "policy", "read"},
		{"policy:manage", "policy", "manage"},
		{"user:read", "user", "read"},
		{"user:manage", "user", "manage"},
		{"simulator:use", "simulator", "use"},
	}

	// 所有登录用户均可访问仪表盘和受行级权限过滤的单据列表页
	caps := []string{"dashboard:view", "document:list"}
	for _, chk := range checks {
		d := abac.Evaluate(policies, abac.Request{
			Subject:      subject,
			ResourceType: chk.resourceType,
			Resource:     map[string]any{},
			Action:       chk.action,
			Env:          env,
		})
		if d.Allowed {
			caps = append(caps, chk.cap)
		}
	}
	return caps, nil
}

// --- PDP 策略模拟沙箱 ---

type SimulateInput struct {
	UserID       uint64         `json:"user_id"`
	Subject      map[string]any `json:"subject"`
	ResourceType string         `json:"resource_type"`
	DocumentID   uint64         `json:"document_id"`
	Resource     map[string]any `json:"resource"`
	Action       string         `json:"action"`
	Env          map[string]any `json:"env"`
}

type SimulateResult struct {
	Request  abac.Request  `json:"request"`
	Decision abac.Decision `json:"decision"`
}

// Simulate 支持选择真实种子用户/单据或自定义属性覆盖，返回完整策略评估追踪。
func (s *ABACService) Simulate(ctx context.Context, tenantID uint64, in SimulateInput, defaultEnv map[string]any) (*SimulateResult, error) {
	subject := map[string]any{}
	if in.UserID > 0 {
		u, err := s.GetUser(ctx, tenantID, in.UserID)
		if err != nil {
			return nil, err
		}
		subject = u.ToSubjectMap()
	}
	for k, v := range in.Subject {
		subject[k] = v
	}

	resType := strings.TrimSpace(in.ResourceType)
	if resType == "" {
		resType = "document"
	}

	resource := map[string]any{}
	if in.DocumentID > 0 && resType == "document" {
		doc, err := s.GetDocument(ctx, tenantID, in.DocumentID)
		if err != nil {
			return nil, err
		}
		resource = doc.ToResourceMap()
	}
	for k, v := range in.Resource {
		resource[k] = v
	}

	env := map[string]any{}
	for k, v := range defaultEnv {
		env[k] = v
	}
	for k, v := range in.Env {
		env[k] = v
	}

	req := abac.Request{
		Subject:      subject,
		ResourceType: resType,
		Resource:     resource,
		Action:       strings.TrimSpace(in.Action),
		Env:          env,
	}
	decision, err := s.Evaluate(ctx, tenantID, req)
	if err != nil {
		return nil, err
	}
	return &SimulateResult{Request: req, Decision: decision}, nil
}

// --- PAP 策略管理（Policy CRUD）---

type PolicyInput struct {
	Code           string                 `json:"code"`
	Name           string                 `json:"name"`
	Description    string                 `json:"description"`
	Effect         string                 `json:"effect"`
	Priority       int                    `json:"priority"`
	ResourceType   string                 `json:"resource_type"`
	Actions        []string               `json:"actions"`
	ConditionLogic string                 `json:"condition_logic"`
	Conditions     []model.PolicyCondition `json:"conditions"`
	Enabled        *bool                  `json:"enabled"`
}

func (s *ABACService) ListPolicies(ctx context.Context, tenantID uint64) ([]model.Policy, error) {
	var policies []model.Policy
	err := s.db.WithContext(ctx).
		Scopes(model.ScopeTenant(tenantID)).
		Order("priority DESC, id ASC").
		Find(&policies).Error
	return policies, err
}

func (s *ABACService) CreatePolicy(ctx context.Context, tenantID uint64, in PolicyInput) (*model.Policy, error) {
	code := strings.TrimSpace(in.Code)
	var exists int64
	if err := s.db.WithContext(ctx).Model(&model.Policy{}).
		Scopes(model.ScopeTenant(tenantID)).
		Where("code = ?", code).
		Count(&exists).Error; err != nil {
		return nil, err
	}
	if exists > 0 {
		return nil, ErrPolicyCodeExists
	}

	enabled := true
	if in.Enabled != nil {
		enabled = *in.Enabled
	}
	logic := normalizeLogic(in.ConditionLogic)
	effect := normalizeEffect(in.Effect)

	p := model.Policy{
		TenantModel:    model.TenantModel{TenantID: tenantID},
		Code:           code,
		Name:           strings.TrimSpace(in.Name),
		Description:    strings.TrimSpace(in.Description),
		Effect:         effect,
		Priority:       in.Priority,
		ResourceType:   strings.TrimSpace(in.ResourceType),
		Actions:        model.StringSlice(in.Actions),
		ConditionLogic: logic,
		Conditions:     model.PolicyConditions(in.Conditions),
		Enabled:        enabled,
	}
	if err := s.db.WithContext(ctx).Create(&p).Error; err != nil {
		return nil, err
	}
	return &p, nil
}

func (s *ABACService) UpdatePolicy(ctx context.Context, tenantID, policyID uint64, in PolicyInput) (*model.Policy, error) {
	var p model.Policy
	if err := s.db.WithContext(ctx).Scopes(model.ScopeTenant(tenantID)).First(&p, policyID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrPolicyNotFound
		}
		return nil, err
	}

	p.Name = strings.TrimSpace(in.Name)
	p.Description = strings.TrimSpace(in.Description)
	p.Effect = normalizeEffect(in.Effect)
	p.Priority = in.Priority
	p.ResourceType = strings.TrimSpace(in.ResourceType)
	p.Actions = model.StringSlice(in.Actions)
	p.ConditionLogic = normalizeLogic(in.ConditionLogic)
	p.Conditions = model.PolicyConditions(in.Conditions)
	if in.Enabled != nil {
		p.Enabled = *in.Enabled
	}

	if err := s.db.WithContext(ctx).Save(&p).Error; err != nil {
		return nil, err
	}
	return &p, nil
}

func (s *ABACService) DeletePolicy(ctx context.Context, tenantID, policyID uint64) error {
	res := s.db.WithContext(ctx).Scopes(model.ScopeTenant(tenantID)).Delete(&model.Policy{}, policyID)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		return ErrPolicyNotFound
	}
	return nil
}

// --- 受控业务单据（Resource PIP + 行级过滤与操作决策）---

type DocumentWithAccess struct {
	model.Document
	Readable        bool                     `json:"readable"`
	AllowedActions  []string                 `json:"allowed_actions"`
	ActionDecisions map[string]abac.Decision `json:"action_decisions"`
}

type DocumentInput struct {
	Title          string        `json:"title"`
	DocType        string        `json:"doc_type"`
	Department     string        `json:"department"`
	Region         string        `json:"region"`
	Classification string        `json:"classification"`
	Amount         float64       `json:"amount"`
	Status         string        `json:"status"`
	Content        string        `json:"content"`
	Attributes     model.JSONMap `json:"attributes"`
}

// ListDocuments 返回当前租户单据列表并实时计算每条单据的 ABAC 权限。
// 默认开启行级过滤（仅返回 readable=true 的单据）；当 includeDenied=true 时返回全部单据并脱敏无权单据内容、展示拒绝原因。
func (s *ABACService) ListDocuments(ctx context.Context, tenantID uint64, user *model.User, env map[string]any, includeDenied bool) ([]DocumentWithAccess, error) {
	policies, err := s.ListPolicies(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	var docs []model.Document
	if err := s.db.WithContext(ctx).
		Scopes(model.ScopeTenant(tenantID)).
		Order("id ASC").
		Find(&docs).Error; err != nil {
		return nil, err
	}

	subject := user.ToSubjectMap()
	actions := []string{"read", "update", "approve", "export", "delete"}
	result := make([]DocumentWithAccess, 0, len(docs))

	for _, doc := range docs {
		resMap := doc.ToResourceMap()
		decisions := make(map[string]abac.Decision, len(actions))
		allowed := make([]string, 0, len(actions))

		for _, act := range actions {
			d := abac.Evaluate(policies, abac.Request{
				Subject:      subject,
				ResourceType: "document",
				Resource:     resMap,
				Action:       act,
				Env:          env,
			})
			decisions[act] = d
			if d.Allowed {
				allowed = append(allowed, act)
			}
		}

		readable := decisions["read"].Allowed
		if !readable && !includeDenied {
			continue
		}
		if !readable {
			doc.Content = "【行级权限受限：当前主体属性或环境条件未通过 read 策略校验】"
		}

		result = append(result, DocumentWithAccess{
			Document:        doc,
			Readable:        readable,
			AllowedActions:  allowed,
			ActionDecisions: decisions,
		})
	}
	return result, nil
}

func (s *ABACService) GetDocument(ctx context.Context, tenantID, docID uint64) (*model.Document, error) {
	var doc model.Document
	if err := s.db.WithContext(ctx).Scopes(model.ScopeTenant(tenantID)).First(&doc, docID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrDocumentNotFound
		}
		return nil, err
	}
	return &doc, nil
}

func (s *ABACService) CreateDocument(ctx context.Context, tenantID uint64, owner *model.User, in DocumentInput) (*model.Document, error) {
	status := strings.TrimSpace(in.Status)
	if status == "" {
		status = "draft"
	}
	docType := strings.TrimSpace(in.DocType)
	if docType == "" {
		docType = "expense"
	}
	dept := strings.TrimSpace(in.Department)
	if dept == "" {
		dept = owner.Department
	}
	region := strings.TrimSpace(in.Region)
	if region == "" {
		region = owner.Region
	}
	classification := strings.TrimSpace(in.Classification)
	if classification == "" {
		classification = "internal"
	}
	attrs := in.Attributes
	if attrs == nil {
		attrs = model.JSONMap{}
	}

	doc := model.Document{
		TenantModel:    model.TenantModel{TenantID: tenantID},
		Title:          strings.TrimSpace(in.Title),
		DocType:        docType,
		Department:     dept,
		Region:         region,
		Classification: classification,
		Amount:         in.Amount,
		Status:         status,
		OwnerID:        owner.ID,
		OwnerName:      owner.Nickname,
		Content:        strings.TrimSpace(in.Content),
		Attributes:     attrs,
	}
	if err := s.db.WithContext(ctx).Create(&doc).Error; err != nil {
		return nil, err
	}
	return &doc, nil
}

func (s *ABACService) UpdateDocument(ctx context.Context, tenantID, docID uint64, in DocumentInput) (*model.Document, error) {
	doc, err := s.GetDocument(ctx, tenantID, docID)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(in.Title) != "" {
		doc.Title = strings.TrimSpace(in.Title)
	}
	if strings.TrimSpace(in.DocType) != "" {
		doc.DocType = strings.TrimSpace(in.DocType)
	}
	if strings.TrimSpace(in.Department) != "" {
		doc.Department = strings.TrimSpace(in.Department)
	}
	if strings.TrimSpace(in.Region) != "" {
		doc.Region = strings.TrimSpace(in.Region)
	}
	if strings.TrimSpace(in.Classification) != "" {
		doc.Classification = strings.TrimSpace(in.Classification)
	}
	doc.Amount = in.Amount
	if strings.TrimSpace(in.Status) != "" {
		doc.Status = strings.TrimSpace(in.Status)
	}
	doc.Content = strings.TrimSpace(in.Content)
	if in.Attributes != nil {
		doc.Attributes = in.Attributes
	}
	if err := s.db.WithContext(ctx).Save(doc).Error; err != nil {
		return nil, err
	}
	return doc, nil
}

func (s *ABACService) ApproveDocument(ctx context.Context, tenantID, docID uint64) (*model.Document, error) {
	doc, err := s.GetDocument(ctx, tenantID, docID)
	if err != nil {
		return nil, err
	}
	doc.Status = "approved"
	if err := s.db.WithContext(ctx).Save(doc).Error; err != nil {
		return nil, err
	}
	return doc, nil
}

func (s *ABACService) DeleteDocument(ctx context.Context, tenantID, docID uint64) error {
	res := s.db.WithContext(ctx).Scopes(model.ScopeTenant(tenantID)).Delete(&model.Document{}, docID)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		return ErrDocumentNotFound
	}
	return nil
}

// --- 主体用户与属性管理（Subject PIP CRUD）---

type CreateUserInput struct {
	Username   string        `json:"username"`
	Password   string        `json:"password"`
	Nickname   string        `json:"nickname"`
	Email      string        `json:"email"`
	Status     int8          `json:"status"`
	Department string        `json:"department"`
	Region     string        `json:"region"`
	Level      int           `json:"level"`
	Clearance  string        `json:"clearance"`
	IsAdmin    bool          `json:"is_admin"`
	MFAEnabled bool          `json:"mfa_enabled"`
	Attributes model.JSONMap `json:"attributes"`
}

type UpdateUserInput struct {
	Nickname   string        `json:"nickname"`
	Email      string        `json:"email"`
	Password   string        `json:"password"`
	Status     int8          `json:"status"`
	Department string        `json:"department"`
	Region     string        `json:"region"`
	Level      int           `json:"level"`
	Clearance  string        `json:"clearance"`
	IsAdmin    bool          `json:"is_admin"`
	MFAEnabled bool          `json:"mfa_enabled"`
	Attributes model.JSONMap `json:"attributes"`
}

func (s *ABACService) ListUsers(ctx context.Context, tenantID uint64) ([]model.User, error) {
	var users []model.User
	err := s.db.WithContext(ctx).
		Scopes(model.ScopeTenant(tenantID)).
		Order("id ASC").
		Find(&users).Error
	return users, err
}

func (s *ABACService) GetUser(ctx context.Context, tenantID, userID uint64) (*model.User, error) {
	var user model.User
	if err := s.db.WithContext(ctx).Scopes(model.ScopeTenant(tenantID)).First(&user, userID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrUserNotFound
		}
		return nil, err
	}
	return &user, nil
}

func (s *ABACService) CreateUser(ctx context.Context, tenantID uint64, in CreateUserInput) (*model.User, error) {
	username := strings.TrimSpace(in.Username)
	var exists int64
	if err := s.db.WithContext(ctx).Model(&model.User{}).
		Scopes(model.ScopeTenant(tenantID)).
		Where("username = ?", username).
		Count(&exists).Error; err != nil {
		return nil, err
	}
	if exists > 0 {
		return nil, ErrUsernameExists
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(in.Password), bcrypt.DefaultCost)
	if err != nil {
		return nil, err
	}

	status := in.Status
	if status == 0 {
		status = model.StatusEnabled
	}
	attrs := in.Attributes
	if attrs == nil {
		attrs = model.JSONMap{}
	}

	user := model.User{
		TenantID:     tenantID,
		Username:     username,
		PasswordHash: string(hash),
		Nickname:     strings.TrimSpace(in.Nickname),
		Email:        strings.TrimSpace(in.Email),
		Status:       status,
		Department:   defaultStr(in.Department, "general"),
		Region:       defaultStr(in.Region, "east"),
		Level:        in.Level,
		Clearance:    defaultStr(in.Clearance, "internal"),
		IsAdmin:      in.IsAdmin,
		MFAEnabled:   in.MFAEnabled,
		Attributes:   attrs,
	}
	if err := s.db.WithContext(ctx).Create(&user).Error; err != nil {
		return nil, err
	}
	return &user, nil
}

func (s *ABACService) UpdateUser(ctx context.Context, tenantID, userID uint64, in UpdateUserInput) (*model.User, error) {
	user, err := s.GetUser(ctx, tenantID, userID)
	if err != nil {
		return nil, err
	}

	user.Nickname = strings.TrimSpace(in.Nickname)
	user.Email = strings.TrimSpace(in.Email)
	user.Status = in.Status
	user.Department = defaultStr(in.Department, user.Department)
	user.Region = defaultStr(in.Region, user.Region)
	user.Level = in.Level
	user.Clearance = defaultStr(in.Clearance, user.Clearance)
	user.IsAdmin = in.IsAdmin
	user.MFAEnabled = in.MFAEnabled
	if in.Attributes != nil {
		user.Attributes = in.Attributes
	}
	if strings.TrimSpace(in.Password) != "" {
		hash, err := bcrypt.GenerateFromPassword([]byte(in.Password), bcrypt.DefaultCost)
		if err != nil {
			return nil, err
		}
		user.PasswordHash = string(hash)
	}

	if err := s.db.WithContext(ctx).Save(user).Error; err != nil {
		return nil, err
	}
	return user, nil
}

func (s *ABACService) DeleteUser(ctx context.Context, tenantID, operatorID, userID uint64) error {
	if operatorID == userID {
		return ErrCannotDeleteSelf
	}
	res := s.db.WithContext(ctx).Scopes(model.ScopeTenant(tenantID)).Delete(&model.User{}, userID)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		return ErrUserNotFound
	}
	return nil
}

func normalizeEffect(e string) string {
	if strings.ToLower(strings.TrimSpace(e)) == model.EffectDeny {
		return model.EffectDeny
	}
	return model.EffectAllow
}

func normalizeLogic(l string) string {
	if strings.ToUpper(strings.TrimSpace(l)) == model.LogicOR {
		return model.LogicOR
	}
	return model.LogicAND
}

func defaultStr(v, fallback string) string {
	if s := strings.TrimSpace(v); s != "" {
		return s
	}
	return fallback
}
