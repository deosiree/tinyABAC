package middleware

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"

	"tinyabac/internal/abac"
	"tinyabac/internal/auth"
	"tinyabac/internal/model"
)

type stubABACEvaluator struct {
	user     *model.User
	policies []model.Policy
}

func (s stubABACEvaluator) LoadSubject(_ context.Context, _ uint64, _ uint64) (*model.User, error) {
	return s.user, nil
}

func (s stubABACEvaluator) Evaluate(_ context.Context, _ uint64, req abac.Request) (abac.Decision, error) {
	return abac.Evaluate(s.policies, req), nil
}

func TestRequireABAC_ResourceAndEnvEnforcement(t *testing.T) {
	gin.SetMode(gin.TestMode)

	eval := stubABACEvaluator{
		user: &model.User{
			BaseModel:  model.BaseModel{ID: 2},
			TenantID:   1,
			Username:   "east_fin_sr",
			Department: "finance",
			Region:     "east",
			Level:      3,
			MFAEnabled: true,
		},
		policies: []model.Policy{
			{
				TenantModel:    model.TenantModel{BaseModel: model.BaseModel{ID: 1}},
				Code:           "deny-external-export",
				Name:           "外网禁止导出机密",
				Effect:         model.EffectDeny,
				Priority:       200,
				ResourceType:   "document",
				Actions:        model.StringSlice{"export"},
				ConditionLogic: model.LogicAND,
				Conditions: model.PolicyConditions{
					{Field: "resource.classification", Operator: "eq", Value: "confidential"},
					{Field: "env.network", Operator: "eq", Value: "external"},
				},
				Enabled: true,
			},
			{
				TenantModel:    model.TenantModel{BaseModel: model.BaseModel{ID: 2}},
				Code:           "allow-sr-export",
				Name:           "高级员工可导出同部门单据",
				Effect:         model.EffectAllow,
				Priority:       80,
				ResourceType:   "document",
				Actions:        model.StringSlice{"export"},
				ConditionLogic: model.LogicAND,
				Conditions: model.PolicyConditions{
					{Field: "subject.level", Operator: "gte", Value: 3},
					{Field: "subject.department", Operator: "eq", ValueRef: "resource.department"},
				},
				Enabled: true,
			},
		},
	}

	loader := func(_ *gin.Context, _ uint64) (map[string]any, int, error) {
		return map[string]any{
			"department":     "finance",
			"classification": "confidential",
		}, http.StatusOK, nil
	}

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set(ContextKeyIdentity, &auth.Identity{UserID: 2, TenantID: 1, Username: "east_fin_sr"})
		c.Set(ContextKeyTenantID, uint64(1))
		c.Next()
	})
	r.POST("/documents/:id/export", RequireABAC(eval, "document", "export", loader, true), func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok"})
	})

	// 1. 内网导出 -> 200 OK
	req1 := httptest.NewRequest(http.MethodPost, "/documents/1/export", nil)
	req1.Header.Set("X-ABAC-Env-Network", "intranet")
	w1 := httptest.NewRecorder()
	r.ServeHTTP(w1, req1)
	if w1.Code != http.StatusOK {
		t.Fatalf("expected 200 on intranet export, got %d (%s)", w1.Code, w1.Body.String())
	}

	// 2. 外网导出 -> 403 Forbidden 且返回命中策略追踪
	req2 := httptest.NewRequest(http.MethodPost, "/documents/1/export", nil)
	req2.Header.Set("X-ABAC-Env-Network", "external")
	w2 := httptest.NewRecorder()
	r.ServeHTTP(w2, req2)
	if w2.Code != http.StatusForbidden {
		t.Fatalf("expected 403 on external export, got %d (%s)", w2.Code, w2.Body.String())
	}
	var payload struct {
		Code int `json:"code"`
		Data struct {
			Decision abac.Decision `json:"decision"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w2.Body.Bytes(), &payload); err != nil {
		t.Fatalf("unmarshal 403 response failed: %v", err)
	}
	if payload.Data.Decision.MatchedPolicyCode != "deny-external-export" {
		t.Fatalf("expected matched_policy_code=deny-external-export, got %+v", payload.Data.Decision)
	}
}
