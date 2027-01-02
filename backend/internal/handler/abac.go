package handler

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"tinyabac/internal/middleware"
	"tinyabac/internal/model"
	"tinyabac/internal/service"
)

type ABACHandler struct {
	svc              *service.ABACService
	allowEnvOverride bool
}

func NewABACHandler(svc *service.ABACService, allowEnvOverride bool) *ABACHandler {
	return &ABACHandler{
		svc:              svc,
		allowEnvOverride: allowEnvOverride,
	}
}

// DocumentResourceLoader 是给 PEP 中间件使用的单据资源属性加载器（Resource PIP）。
func (h *ABACHandler) DocumentResourceLoader() middleware.ResourceLoader {
	return func(c *gin.Context, tenantID uint64) (map[string]any, int, error) {
		docID, err := strconv.ParseUint(c.Param("id"), 10, 64)
		if err != nil {
			return nil, http.StatusBadRequest, errors.New("invalid document id")
		}
		doc, err := h.svc.GetDocument(c.Request.Context(), tenantID, docID)
		if err != nil {
			if errors.Is(err, service.ErrDocumentNotFound) {
				return nil, http.StatusNotFound, err
			}
			return nil, http.StatusInternalServerError, err
		}
		return doc.ToResourceMap(), http.StatusOK, nil
	}
}

// --- Documents ---

// ListDocuments GET /api/documents?include_denied=true|false
func (h *ABACHandler) ListDocuments(c *gin.Context) {
	id, ok := middleware.GetIdentity(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"code": http.StatusUnauthorized, "message": "unauthenticated", "data": nil})
		return
	}
	user, err := h.svc.LoadSubject(c.Request.Context(), id.TenantID, id.UserID)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"code": http.StatusUnauthorized, "message": "subject not found", "data": nil})
		return
	}
	env := middleware.CollectEnv(c, user, h.allowEnvOverride)
	includeDenied := c.Query("include_denied") == "true"

	items, err := h.svc.ListDocuments(c.Request.Context(), id.TenantID, user, env, includeDenied)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"code": http.StatusInternalServerError, "message": "list documents failed", "data": nil})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"code":    0,
		"message": "ok",
		"data": gin.H{
			"items": items,
			"env":   env,
		},
	})
}

// GetDocument GET /api/documents/:id
func (h *ABACHandler) GetDocument(c *gin.Context) {
	docID, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": "invalid document id", "data": nil})
		return
	}
	doc, err := h.svc.GetDocument(c.Request.Context(), middleware.GetTenantID(c), docID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"code": http.StatusNotFound, "message": err.Error(), "data": nil})
		return
	}
	decision, _ := middleware.GetDecision(c)
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": gin.H{"document": doc, "decision": decision}})
}

type documentRequest struct {
	Title          string        `json:"title" binding:"required,min=2,max=200"`
	DocType        string        `json:"doc_type"`
	Department     string        `json:"department"`
	Region         string        `json:"region"`
	Classification string        `json:"classification"`
	Amount         float64       `json:"amount"`
	Status         string        `json:"status"`
	Content        string        `json:"content"`
	Attributes     model.JSONMap `json:"attributes"`
}

// CreateDocument POST /api/documents
func (h *ABACHandler) CreateDocument(c *gin.Context) {
	var req documentRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": err.Error(), "data": nil})
		return
	}
	subject, _ := middleware.GetSubject(c)
	doc, err := h.svc.CreateDocument(c.Request.Context(), middleware.GetTenantID(c), subject, service.DocumentInput{
		Title:          req.Title,
		DocType:        req.DocType,
		Department:     req.Department,
		Region:         req.Region,
		Classification: req.Classification,
		Amount:         req.Amount,
		Status:         req.Status,
		Content:        req.Content,
		Attributes:     req.Attributes,
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"code": http.StatusInternalServerError, "message": err.Error(), "data": nil})
		return
	}
	decision, _ := middleware.GetDecision(c)
	c.JSON(http.StatusCreated, gin.H{"code": 0, "message": "ok", "data": gin.H{"document": doc, "decision": decision}})
}

// UpdateDocument PUT /api/documents/:id
func (h *ABACHandler) UpdateDocument(c *gin.Context) {
	docID, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": "invalid document id", "data": nil})
		return
	}
	var req documentRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": err.Error(), "data": nil})
		return
	}
	doc, err := h.svc.UpdateDocument(c.Request.Context(), middleware.GetTenantID(c), docID, service.DocumentInput{
		Title:          req.Title,
		DocType:        req.DocType,
		Department:     req.Department,
		Region:         req.Region,
		Classification: req.Classification,
		Amount:         req.Amount,
		Status:         req.Status,
		Content:        req.Content,
		Attributes:     req.Attributes,
	})
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"code": http.StatusNotFound, "message": err.Error(), "data": nil})
		return
	}
	decision, _ := middleware.GetDecision(c)
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": gin.H{"document": doc, "decision": decision}})
}

// ApproveDocument POST /api/documents/:id/approve
func (h *ABACHandler) ApproveDocument(c *gin.Context) {
	docID, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": "invalid document id", "data": nil})
		return
	}
	doc, err := h.svc.ApproveDocument(c.Request.Context(), middleware.GetTenantID(c), docID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"code": http.StatusNotFound, "message": err.Error(), "data": nil})
		return
	}
	decision, _ := middleware.GetDecision(c)
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": gin.H{"document": doc, "decision": decision}})
}

// ExportDocument POST /api/documents/:id/export
func (h *ABACHandler) ExportDocument(c *gin.Context) {
	docID, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": "invalid document id", "data": nil})
		return
	}
	doc, err := h.svc.GetDocument(c.Request.Context(), middleware.GetTenantID(c), docID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"code": http.StatusNotFound, "message": err.Error(), "data": nil})
		return
	}
	decision, _ := middleware.GetDecision(c)
	c.JSON(http.StatusOK, gin.H{
		"code":    0,
		"message": "ok",
		"data": gin.H{
			"exported_at": time.Now().Format(time.RFC3339),
			"document":    doc,
			"decision":    decision,
		},
	})
}

// DeleteDocument DELETE /api/documents/:id
func (h *ABACHandler) DeleteDocument(c *gin.Context) {
	docID, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": "invalid document id", "data": nil})
		return
	}
	if err := h.svc.DeleteDocument(c.Request.Context(), middleware.GetTenantID(c), docID); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"code": http.StatusNotFound, "message": err.Error(), "data": nil})
		return
	}
	decision, _ := middleware.GetDecision(c)
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": gin.H{"decision": decision}})
}

// --- Policies (PAP) ---

// ListPolicies GET /api/policies
func (h *ABACHandler) ListPolicies(c *gin.Context) {
	policies, err := h.svc.ListPolicies(c.Request.Context(), middleware.GetTenantID(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"code": http.StatusInternalServerError, "message": "list policies failed", "data": nil})
		return
	}
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": policies})
}

type policyRequest struct {
	Code           string                  `json:"code" binding:"required,min=2,max=100"`
	Name           string                  `json:"name" binding:"required,min=2,max=128"`
	Description    string                  `json:"description"`
	Effect         string                  `json:"effect" binding:"required,oneof=allow deny"`
	Priority       int                     `json:"priority"`
	ResourceType   string                  `json:"resource_type" binding:"required"`
	Actions        []string                `json:"actions" binding:"required,min=1"`
	ConditionLogic string                  `json:"condition_logic"`
	Conditions     []model.PolicyCondition `json:"conditions"`
	Enabled        *bool                   `json:"enabled"`
}

// CreatePolicy POST /api/policies
func (h *ABACHandler) CreatePolicy(c *gin.Context) {
	var req policyRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": err.Error(), "data": nil})
		return
	}
	p, err := h.svc.CreatePolicy(c.Request.Context(), middleware.GetTenantID(c), service.PolicyInput{
		Code:           req.Code,
		Name:           req.Name,
		Description:    req.Description,
		Effect:         req.Effect,
		Priority:       req.Priority,
		ResourceType:   req.ResourceType,
		Actions:        req.Actions,
		ConditionLogic: req.ConditionLogic,
		Conditions:     req.Conditions,
		Enabled:        req.Enabled,
	})
	if err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, service.ErrPolicyCodeExists) {
			status = http.StatusConflict
		}
		c.JSON(status, gin.H{"code": status, "message": err.Error(), "data": nil})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"code": 0, "message": "ok", "data": p})
}

type updatePolicyRequest struct {
	Name           string                  `json:"name" binding:"required,min=2,max=128"`
	Description    string                  `json:"description"`
	Effect         string                  `json:"effect" binding:"required,oneof=allow deny"`
	Priority       int                     `json:"priority"`
	ResourceType   string                  `json:"resource_type" binding:"required"`
	Actions        []string                `json:"actions" binding:"required,min=1"`
	ConditionLogic string                  `json:"condition_logic"`
	Conditions     []model.PolicyCondition `json:"conditions"`
	Enabled        *bool                   `json:"enabled"`
}

// UpdatePolicy PUT /api/policies/:id
func (h *ABACHandler) UpdatePolicy(c *gin.Context) {
	policyID, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": "invalid policy id", "data": nil})
		return
	}
	var req updatePolicyRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": err.Error(), "data": nil})
		return
	}
	p, err := h.svc.UpdatePolicy(c.Request.Context(), middleware.GetTenantID(c), policyID, service.PolicyInput{
		Name:           req.Name,
		Description:    req.Description,
		Effect:         req.Effect,
		Priority:       req.Priority,
		ResourceType:   req.ResourceType,
		Actions:        req.Actions,
		ConditionLogic: req.ConditionLogic,
		Conditions:     req.Conditions,
		Enabled:        req.Enabled,
	})
	if err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, service.ErrPolicyNotFound) {
			status = http.StatusNotFound
		}
		c.JSON(status, gin.H{"code": status, "message": err.Error(), "data": nil})
		return
	}
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": p})
}

// DeletePolicy DELETE /api/policies/:id
func (h *ABACHandler) DeletePolicy(c *gin.Context) {
	policyID, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": "invalid policy id", "data": nil})
		return
	}
	if err := h.svc.DeletePolicy(c.Request.Context(), middleware.GetTenantID(c), policyID); err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, service.ErrPolicyNotFound) {
			status = http.StatusNotFound
		}
		c.JSON(status, gin.H{"code": status, "message": err.Error(), "data": nil})
		return
	}
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": nil})
}

// --- PDP Simulator ---

// Simulate POST /api/abac/simulate
func (h *ABACHandler) Simulate(c *gin.Context) {
	var req service.SimulateInput
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": err.Error(), "data": nil})
		return
	}
	if req.Action == "" {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": "action is required", "data": nil})
		return
	}
	subject, _ := middleware.GetSubject(c)
	defaultEnv := middleware.CollectEnv(c, subject, h.allowEnvOverride)
	res, err := h.svc.Simulate(c.Request.Context(), middleware.GetTenantID(c), req, defaultEnv)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": err.Error(), "data": nil})
		return
	}
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": res})
}

// --- Users (Subject PIP) ---

type createUserRequest struct {
	Username   string        `json:"username" binding:"required,min=2,max=64"`
	Password   string        `json:"password" binding:"required,min=6,max=64"`
	Nickname   string        `json:"nickname" binding:"max=64"`
	Email      string        `json:"email" binding:"omitempty,email"`
	Status     int8          `json:"status"`
	Department string        `json:"department"`
	Region     string        `json:"region"`
	Level      int           `json:"level"`
	Clearance  string        `json:"clearance"`
	IsAdmin    bool          `json:"is_admin"`
	MFAEnabled bool          `json:"mfa_enabled"`
	Attributes model.JSONMap `json:"attributes"`
}

type updateUserRequest struct {
	Nickname   string        `json:"nickname" binding:"max=64"`
	Email      string        `json:"email" binding:"omitempty,email"`
	Password   string        `json:"password" binding:"omitempty,min=6,max=64"`
	Status     int8          `json:"status" binding:"oneof=0 1"`
	Department string        `json:"department"`
	Region     string        `json:"region"`
	Level      int           `json:"level"`
	Clearance  string        `json:"clearance"`
	IsAdmin    bool          `json:"is_admin"`
	MFAEnabled bool          `json:"mfa_enabled"`
	Attributes model.JSONMap `json:"attributes"`
}

// ListUsers GET /api/users
func (h *ABACHandler) ListUsers(c *gin.Context) {
	users, err := h.svc.ListUsers(c.Request.Context(), middleware.GetTenantID(c))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"code": http.StatusInternalServerError, "message": "list users failed", "data": nil})
		return
	}
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": users})
}

// CreateUser POST /api/users
func (h *ABACHandler) CreateUser(c *gin.Context) {
	var req createUserRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": err.Error(), "data": nil})
		return
	}
	user, err := h.svc.CreateUser(c.Request.Context(), middleware.GetTenantID(c), service.CreateUserInput{
		Username:   req.Username,
		Password:   req.Password,
		Nickname:   req.Nickname,
		Email:      req.Email,
		Status:     req.Status,
		Department: req.Department,
		Region:     req.Region,
		Level:      req.Level,
		Clearance:  req.Clearance,
		IsAdmin:    req.IsAdmin,
		MFAEnabled: req.MFAEnabled,
		Attributes: req.Attributes,
	})
	if err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, service.ErrUsernameExists) {
			status = http.StatusConflict
		}
		c.JSON(status, gin.H{"code": status, "message": err.Error(), "data": nil})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"code": 0, "message": "ok", "data": user})
}

// UpdateUser PUT /api/users/:id
func (h *ABACHandler) UpdateUser(c *gin.Context) {
	userID, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": "invalid user id", "data": nil})
		return
	}
	var req updateUserRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": err.Error(), "data": nil})
		return
	}
	user, err := h.svc.UpdateUser(c.Request.Context(), middleware.GetTenantID(c), userID, service.UpdateUserInput{
		Nickname:   req.Nickname,
		Email:      req.Email,
		Password:   req.Password,
		Status:     req.Status,
		Department: req.Department,
		Region:     req.Region,
		Level:      req.Level,
		Clearance:  req.Clearance,
		IsAdmin:    req.IsAdmin,
		MFAEnabled: req.MFAEnabled,
		Attributes: req.Attributes,
	})
	if err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, service.ErrUserNotFound) {
			status = http.StatusNotFound
		}
		c.JSON(status, gin.H{"code": status, "message": err.Error(), "data": nil})
		return
	}
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": user})
}

// DeleteUser DELETE /api/users/:id
func (h *ABACHandler) DeleteUser(c *gin.Context) {
	userID, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"code": http.StatusBadRequest, "message": "invalid user id", "data": nil})
		return
	}
	id, ok := middleware.GetIdentity(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"code": http.StatusUnauthorized, "message": "unauthenticated", "data": nil})
		return
	}
	if err := h.svc.DeleteUser(c.Request.Context(), id.TenantID, id.UserID, userID); err != nil {
		status := http.StatusInternalServerError
		switch {
		case errors.Is(err, service.ErrCannotDeleteSelf):
			status = http.StatusBadRequest
		case errors.Is(err, service.ErrUserNotFound):
			status = http.StatusNotFound
		}
		c.JSON(status, gin.H{"code": status, "message": err.Error(), "data": nil})
		return
	}
	c.JSON(http.StatusOK, gin.H{"code": 0, "message": "ok", "data": nil})
}
