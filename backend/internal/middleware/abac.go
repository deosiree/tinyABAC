package middleware

import (
	"context"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"tinyabac/internal/abac"
	"tinyabac/internal/model"
)

const (
	ContextKeySubject  = "abac_subject"
	ContextKeyEnv      = "abac_env"
	ContextKeyDecision = "abac_decision"
)

// ABACEvaluator 抽象 Subject 加载与 PDP 决策能力，方便 PEP 中间件解耦与单测。
type ABACEvaluator interface {
	LoadSubject(ctx context.Context, tenantID, userID uint64) (*model.User, error)
	Evaluate(ctx context.Context, tenantID uint64, req abac.Request) (abac.Decision, error)
}

// ResourceLoader 由业务路由按需提供，用于把目标资源实体（如指定 ID 的 Document）加载为属性字典。
type ResourceLoader func(c *gin.Context, tenantID uint64) (map[string]any, int, error)

// CollectEnv 收集当前请求的环境属性（Environment PIP）。
// 在非生产环境下允许通过 X-ABAC-Env-* 请求头模拟时段、内外网与 MFA 状态，便于开发测试与演示。
func CollectEnv(c *gin.Context, user *model.User, allowOverride bool) map[string]any {
	now := time.Now()
	weekday := int(now.Weekday())
	if weekday == 0 {
		weekday = 7
	}
	ip := c.ClientIP()
	network := detectNetwork(ip)
	hour := now.Hour()
	mfaVerified := false
	if user != nil {
		mfaVerified = user.MFAEnabled
	}

	if allowOverride {
		if hStr := strings.TrimSpace(c.GetHeader("X-ABAC-Env-Hour")); hStr != "" {
			if h, err := strconv.Atoi(hStr); err == nil && h >= 0 && h <= 23 {
				hour = h
			}
		}
		if netHdr := strings.ToLower(strings.TrimSpace(c.GetHeader("X-ABAC-Env-Network"))); netHdr == "intranet" || netHdr == "external" {
			network = netHdr
		}
		if mfaHdr := strings.TrimSpace(c.GetHeader("X-ABAC-Env-MFA")); mfaHdr != "" {
			if b, err := strconv.ParseBool(mfaHdr); err == nil {
				mfaVerified = b
			}
		}
	}

	return map[string]any{
		"hour":         hour,
		"weekday":      weekday,
		"is_workday":   weekday >= 1 && weekday <= 5,
		"ip":           ip,
		"network":      network,
		"mfa_verified": mfaVerified,
		"time":         now.Format(time.RFC3339),
	}
}

func detectNetwork(rawIP string) string {
	ip := net.ParseIP(strings.TrimSpace(rawIP))
	if ip == nil {
		return "intranet"
	}
	if ip.IsLoopback() || ip.IsPrivate() {
		return "intranet"
	}
	return "external"
}

// RequireABAC 是策略执行点（PEP）中间件：实时加载主体属性、资源属性与环境属性并交由 PDP 裁决。
// 拒绝时返回 403 并附带完整 Decision 追踪信息，明确告知命中的策略与条件求值细节。
func RequireABAC(pdp ABACEvaluator, resourceType, action string, loader ResourceLoader, allowEnvOverride bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, ok := GetIdentity(c)
		if !ok {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
				"code":    http.StatusUnauthorized,
				"message": "unauthenticated",
				"data":    nil,
			})
			return
		}

		user, err := pdp.LoadSubject(c.Request.Context(), id.TenantID, id.UserID)
		if err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
				"code":    http.StatusUnauthorized,
				"message": "subject not found or disabled",
				"data":    nil,
			})
			return
		}

		env := CollectEnv(c, user, allowEnvOverride)
		var resourceMap map[string]any
		if loader != nil {
			res, statusCode, err := loader(c, id.TenantID)
			if err != nil {
				if statusCode == 0 {
					statusCode = http.StatusBadRequest
				}
				c.AbortWithStatusJSON(statusCode, gin.H{
					"code":    statusCode,
					"message": err.Error(),
					"data":    nil,
				})
				return
			}
			resourceMap = res
		}

		decision, err := pdp.Evaluate(c.Request.Context(), id.TenantID, abac.Request{
			Subject:      user.ToSubjectMap(),
			ResourceType: resourceType,
			Resource:     resourceMap,
			Action:       action,
			Env:          env,
		})
		if err != nil {
			c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{
				"code":    http.StatusInternalServerError,
				"message": "abac evaluation failed",
				"data":    nil,
			})
			return
		}

		c.Set(ContextKeySubject, user)
		c.Set(ContextKeyEnv, env)
		c.Set(ContextKeyDecision, decision)

		if !decision.Allowed {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{
				"code":    http.StatusForbidden,
				"message": decision.Reason,
				"data": gin.H{
					"decision": decision,
				},
			})
			return
		}

		c.Next()
	}
}

func GetSubject(c *gin.Context) (*model.User, bool) {
	v, ok := c.Get(ContextKeySubject)
	if !ok {
		return nil, false
	}
	u, ok := v.(*model.User)
	return u, ok
}

func GetEnv(c *gin.Context) map[string]any {
	if v, ok := c.Get(ContextKeyEnv); ok {
		if env, ok2 := v.(map[string]any); ok2 {
			return env
		}
	}
	return map[string]any{}
}

func GetDecision(c *gin.Context) (abac.Decision, bool) {
	v, ok := c.Get(ContextKeyDecision)
	if !ok {
		return abac.Decision{}, false
	}
	d, ok := v.(abac.Decision)
	return d, ok
}
