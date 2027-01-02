package main

import (
	"context"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/redis/go-redis/v9"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"

	"tinyabac/internal/auth"
	"tinyabac/internal/config"
	"tinyabac/internal/handler"
	"tinyabac/internal/middleware"
	"tinyabac/internal/model"
	"tinyabac/internal/service"
	"tinyabac/web"
)

func main() {
	cfg := config.Load()

	// 1. 初始化 PostgreSQL、自动迁移与幂等 Seed
	db, err := gorm.Open(postgres.Open(cfg.DBDSN), &gorm.Config{})
	if err != nil {
		log.Fatalf("connect postgres failed: %v", err)
	}
	if err := model.AutoMigrate(db); err != nil {
		log.Fatalf("auto migrate failed: %v", err)
	}
	if err := service.Seed(db); err != nil {
		log.Fatalf("seed failed: %v", err)
	}

	// 2. 初始化 Redis
	rdb := redis.NewClient(&redis.Options{
		Addr:     cfg.RedisAddr,
		Password: cfg.RedisPassword,
		DB:       cfg.RedisDB,
	})
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := rdb.Ping(ctx).Err(); err != nil {
		log.Fatalf("connect redis failed: %v", err)
	}

	// 3. 按 AUTH_MODE 装配认证策略
	var authProvider auth.Provider
	switch strings.ToLower(cfg.AuthMode) {
	case "session":
		authProvider = auth.NewSessionProvider(cfg.SessionCookieName, cfg.SessionTTL, cfg.SessionCookieSecure, rdb)
	default:
		authProvider = auth.NewJWTProvider(cfg.JWTSecret, cfg.JWTAccessTTL, rdb)
	}

	// 4. 装配 Service 与 Handler
	allowEnvOverride := cfg.AppEnv != "production"
	authSvc := service.NewAuthService(db)
	abacSvc := service.NewABACService(db)
	authHandler := handler.NewAuthHandler(authSvc, abacSvc, authProvider, allowEnvOverride)
	abacHandler := handler.NewABACHandler(abacSvc, allowEnvOverride)

	// 5. 初始化路由（所有受控接口均经由 PEP 中间件按 S-R-A-E 四维属性实时裁决）
	if cfg.AppEnv == "production" {
		gin.SetMode(gin.ReleaseMode)
	}
	r := gin.Default()

	r.GET("/api/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"code":    0,
			"message": "ok",
			"data": gin.H{
				"app":                "tinyABAC",
				"auth_mode":          cfg.AuthMode,
				"allow_env_override": allowEnvOverride,
			},
		})
	})
	r.POST("/api/auth/login", authHandler.Login)

	docLoader := abacHandler.DocumentResourceLoader()
	pep := func(resourceType, action string, loader middleware.ResourceLoader) gin.HandlerFunc {
		return middleware.RequireABAC(abacSvc, resourceType, action, loader, allowEnvOverride)
	}

	protected := r.Group("/api", middleware.Auth(authProvider))
	{
		protected.POST("/auth/logout", authHandler.Logout)
		protected.GET("/me", authHandler.Me)

		// 受控业务单据（行级过滤 + 资源级 ABAC PEP）
		protected.GET("/documents", abacHandler.ListDocuments)
		protected.POST("/documents", pep("document", "create", nil), abacHandler.CreateDocument)
		protected.GET("/documents/:id", pep("document", "read", docLoader), abacHandler.GetDocument)
		protected.PUT("/documents/:id", pep("document", "update", docLoader), abacHandler.UpdateDocument)
		protected.POST("/documents/:id/approve", pep("document", "approve", docLoader), abacHandler.ApproveDocument)
		protected.POST("/documents/:id/export", pep("document", "export", docLoader), abacHandler.ExportDocument)
		protected.DELETE("/documents/:id", pep("document", "delete", docLoader), abacHandler.DeleteDocument)

		// 策略中心（PAP）
		protected.GET("/policies", pep("policy", "read", nil), abacHandler.ListPolicies)
		protected.POST("/policies", pep("policy", "manage", nil), abacHandler.CreatePolicy)
		protected.PUT("/policies/:id", pep("policy", "manage", nil), abacHandler.UpdatePolicy)
		protected.DELETE("/policies/:id", pep("policy", "manage", nil), abacHandler.DeletePolicy)

		// 策略模拟沙箱（PDP What-If）
		protected.POST("/abac/simulate", pep("simulator", "use", nil), abacHandler.Simulate)

		// 主体用户与属性管理（Subject PIP）
		protected.GET("/users", pep("user", "read", nil), abacHandler.ListUsers)
		protected.POST("/users", pep("user", "manage", nil), abacHandler.CreateUser)
		protected.PUT("/users/:id", pep("user", "manage", nil), abacHandler.UpdateUser)
		protected.DELETE("/users/:id", pep("user", "manage", nil), abacHandler.DeleteUser)
	}

	// 6. 托管内嵌前端静态资源与 SPA 路由回退
	web.RegisterSPA(r)

	addr := ":" + cfg.AppPort
	log.Printf("tinyABAC server listening on %s (auth_mode=%s, env_override=%v)", addr, cfg.AuthMode, allowEnvOverride)
	if err := r.Run(addr); err != nil {
		log.Fatalf("server exit: %v", err)
	}
}
