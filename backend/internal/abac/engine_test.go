package abac

import (
	"testing"

	"tinyabac/internal/model"
)

func samplePolicies() []model.Policy {
	return []model.Policy{
		{
			TenantModel:    model.TenantModel{BaseModel: model.BaseModel{ID: 1}},
			Code:           "deny-confidential-external",
			Name:           "禁止外网导出机密单据",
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
			TenantModel:    model.TenantModel{BaseModel: model.BaseModel{ID: 2}},
			Code:           "deny-approve-after-hours",
			Name:           "非工作时间禁止审批",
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
			TenantModel:    model.TenantModel{BaseModel: model.BaseModel{ID: 3}},
			Code:           "allow-admin-all",
			Name:           "管理员全量权限",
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
			TenantModel:    model.TenantModel{BaseModel: model.BaseModel{ID: 4}},
			Code:           "allow-finance-jr-approve",
			Name:           "同大区初级财务审批 <= 10000",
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
			TenantModel:    model.TenantModel{BaseModel: model.BaseModel{ID: 5}},
			Code:           "allow-owner-draft",
			Name:           "创建者可编辑自己的草稿",
			Effect:         model.EffectAllow,
			Priority:       70,
			ResourceType:   "document",
			Actions:        model.StringSlice{"update", "delete"},
			ConditionLogic: model.LogicAND,
			Conditions: model.PolicyConditions{
				{Field: "resource.owner_id", Operator: "eq", ValueRef: "subject.id"},
				{Field: "resource.status", Operator: "eq", Value: "draft"},
			},
			Enabled: true,
		},
		{
			TenantModel:    model.TenantModel{BaseModel: model.BaseModel{ID: 6}},
			Code:           "disabled-allow",
			Name:           "已禁用策略不生效",
			Effect:         model.EffectAllow,
			Priority:       999,
			ResourceType:   "*",
			Actions:        model.StringSlice{"*"},
			ConditionLogic: model.LogicAND,
			Conditions:     model.PolicyConditions{},
			Enabled:        false,
		},
	}
}

func TestEvaluate_CrossAttributeAndNumericThreshold(t *testing.T) {
	policies := samplePolicies()

	// 华东初级财务在工作时间审批华东 ¥4800 报销单 -> ALLOW
	d1 := Evaluate(policies, Request{
		Subject:      map[string]any{"id": uint64(2), "department": "finance", "region": "east", "level": 1, "is_admin": false},
		ResourceType: "document",
		Resource:     map[string]any{"type": "expense", "region": "east", "amount": 4800.0},
		Action:       "approve",
		Env:          map[string]any{"hour": 10, "network": "intranet"},
	})
	if !d1.Allowed || d1.MatchedPolicyCode != "allow-finance-jr-approve" {
		t.Fatalf("expected ALLOW via allow-finance-jr-approve, got %+v", d1)
	}

	// 金额超限 (¥38000 > 10000) -> DEFAULT DENY
	d2 := Evaluate(policies, Request{
		Subject:      map[string]any{"id": uint64(2), "department": "finance", "region": "east", "level": 1, "is_admin": false},
		ResourceType: "document",
		Resource:     map[string]any{"type": "expense", "region": "east", "amount": 38000.0},
		Action:       "approve",
		Env:          map[string]any{"hour": 10, "network": "intranet"},
	})
	if d2.Allowed || d2.Effect != "default_deny" {
		t.Fatalf("expected default_deny for amount > 10000, got %+v", d2)
	}

	// 跨大区 (subject.region=east != resource.region=south) -> DEFAULT DENY
	d3 := Evaluate(policies, Request{
		Subject:      map[string]any{"id": uint64(2), "department": "finance", "region": "east", "level": 1, "is_admin": false},
		ResourceType: "document",
		Resource:     map[string]any{"type": "expense", "region": "south", "amount": 4800.0},
		Action:       "approve",
		Env:          map[string]any{"hour": 10, "network": "intranet"},
	})
	if d3.Allowed {
		t.Fatalf("expected deny for cross-region approval, got %+v", d3)
	}
}

func TestEvaluate_DenyOverridesAllow(t *testing.T) {
	policies := samplePolicies()

	// 即使是管理员，外网导出机密单据也必须被显式拒绝策略拦截
	d := Evaluate(policies, Request{
		Subject:      map[string]any{"id": uint64(1), "is_admin": true, "level": 5},
		ResourceType: "document",
		Resource:     map[string]any{"classification": "confidential"},
		Action:       "export",
		Env:          map[string]any{"network": "external", "hour": 14},
	})
	if d.Allowed || d.Effect != model.EffectDeny || d.MatchedPolicyCode != "deny-confidential-external" {
		t.Fatalf("expected explicit deny-confidential-external to override admin allow, got %+v", d)
	}
}

func TestEvaluate_ORLogicAfterHoursDeny(t *testing.T) {
	policies := samplePolicies()

	// 22:00 非工作时间审批 -> 命中 OR 条件 (hour < 9 OR hour > 18) 被拒绝
	d := Evaluate(policies, Request{
		Subject:      map[string]any{"id": uint64(2), "department": "finance", "region": "east", "level": 1},
		ResourceType: "document",
		Resource:     map[string]any{"type": "expense", "region": "east", "amount": 4800.0},
		Action:       "approve",
		Env:          map[string]any{"hour": 22, "network": "intranet"},
	})
	if d.Allowed || d.MatchedPolicyCode != "deny-approve-after-hours" {
		t.Fatalf("expected deny-approve-after-hours at 22:00, got %+v", d)
	}
}

func TestEvaluate_OwnerDraftNumericTypeInterop(t *testing.T) {
	policies := samplePolicies()

	// uint64(7) 与 float64(7)（JSON 反序列化常见类型）应被视为相等
	d := Evaluate(policies, Request{
		Subject:      map[string]any{"id": uint64(7)},
		ResourceType: "document",
		Resource:     map[string]any{"owner_id": float64(7), "status": "draft"},
		Action:       "update",
		Env:          map[string]any{"hour": 10},
	})
	if !d.Allowed || d.MatchedPolicyCode != "allow-owner-draft" {
		t.Fatalf("expected allow-owner-draft with numeric interop, got %+v", d)
	}
}

func TestEvaluate_OperatorsContainsAndNotIn(t *testing.T) {
	policies := []model.Policy{
		{
			TenantModel:    model.TenantModel{BaseModel: model.BaseModel{ID: 10}},
			Code:           "allow-tag-match",
			Name:           "标签包含与排除",
			Effect:         model.EffectAllow,
			Priority:       50,
			ResourceType:   "document",
			Actions:        model.StringSlice{"read"},
			ConditionLogic: model.LogicAND,
			Conditions: model.PolicyConditions{
				{Field: "subject.tags", Operator: "contains", Value: "auditor"},
				{Field: "resource.region", Operator: "not_in", Value: []string{"restricted"}},
			},
			Enabled: true,
		},
	}

	d := Evaluate(policies, Request{
		Subject:      map[string]any{"tags": []string{"finance", "auditor"}},
		ResourceType: "document",
		Resource:     map[string]any{"region": "east"},
		Action:       "read",
	})
	if !d.Allowed {
		t.Fatalf("expected allow for contains + not_in, got %+v", d)
	}
}
