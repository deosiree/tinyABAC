# AGENTS.md — tinyABAC 开发规范（ABAC 模板库 SOP）

本文件用于约束 AI 编程工具在 `tinyABAC` 仓库中的代码风格、ABAC 架构边界与新增模块 SOP，保持项目极简、可解释、零角色爆炸。

## 1. 核心架构原则（ABAC 四组件闭环）

- **Monorepo 结构**：`backend/`（Go + Gin + GORM + 纯 Go ABAC 引擎）与 `frontend/`（React + Vite + TypeScript + Zustand + TanStack Query + 内置 Mock PDP 引擎）。
- **做减法**：不引入 Wire 等重型 DI 框架；不引入 Casbin 复杂模型文件；禁止在代码中回退到 RBAC 组合角色表（`roles` / `user_roles` / `role_menus`）。
- **三层后端**：严格遵循 `handler -> service -> model`，外加独立的纯函数决策引擎包 `internal/abac/`（零数据库依赖，100% 单元测试覆盖）。
- **ABAC 四角色职责边界**：
  - **PIP（Policy Information Point）**：
    - 主体属性来自 `model.User.ToSubjectMap()`（按请求实时从 DB 加载，确保属性变更立即生效）；
    - 资源属性来自各业务实体的 `ToResourceMap()`（由路由上的 `ResourceLoader` 加载）；
    - 环境属性来自 `middleware.CollectEnv()`（采集时间、内外网、MFA 状态；仅非生产环境允许 `X-ABAC-Env-*` 模拟头）。
  - **PDP（Policy Decision Point）**：`internal/abac.Evaluate()`，采用 **`deny-overrides`（显式拒绝优先，默认拒绝）**，必须返回可解释的 `Decision` 与逐条 `PolicyTrace`。
  - **PEP（Policy Enforcement Point）**：
    - 写操作与单资源读操作统一在路由层挂载 `middleware.RequireABAC(abacSvc, resourceType, action, loader, allowEnvOverride)`；
    - 列表查询操作在 `service` 层对每条记录执行行级评估并附带 `allowed_actions` 与 `action_decisions`；
    - 拦截返回 `403` 时必须在 `data.decision` 中透出 `Decision`，严禁只返回模糊的 `"forbidden"` 字符串。
  - **PAP（Policy Administration Point）**：策略统一以结构化 JSONB 存储在 `policies` 表中，经由 `/api/policies` 与前端「ABAC 策略中心」管理。

## 2. 后端规范（Go）

- **认证解耦**：业务逻辑与中间件只依赖 `internal/auth.Provider` 接口，`auth.Identity` 仅保存最小身份（`UserID` / `TenantID` / `Username` / `IsAdmin`），不要把易变的主体属性写死在 JWT 里作为鉴权唯一来源。
- **多租户隔离**：所有业务表（包括 `policies` 与自定义业务资源）必须嵌入 `model.TenantModel`；所有查询、更新、删除与策略加载必须叠加 `model.ScopeTenant(tenantID)`。
- **策略条件 DSL 约定**：
  - `field` 支持点分路径：`subject.*`、`resource.*`、`env.*`；
  - `operator` 支持：`eq`、`neq`、`gt`、`gte`、`lt`、`lte`、`in`、`not_in`、`contains`；
  - 优先使用 `value_ref`（如 `subject.region eq resource.region`、`resource.owner_id eq subject.id`）表达动态关系，避免为每个大区/部门复制多条静态策略。
- **统一响应**：所有 HTTP 接口返回 `{ "code": 0, "message": "ok", "data": ... }`。

## 3. 前端规范（React）与 Mock 对齐

- **请求与环境透传**：统一使用 `src/api/client.ts`（自动附带 `Bearer` Token、`credentials: 'include'`，并在开启环境模拟时附带 `X-ABAC-Env-*` 头）。
- **权限组件**：
  - 模块/页面级能力控制使用 `<Can cap="policy:manage">` 与路由守卫 `<RequireCap cap="policy:read">`；
  - 单条资源实例的操作按钮使用 `<Can actions={item.allowed_actions} action="approve">`。
- **Mock 与后端同构约定**：
  - 修改策略评估语义时，必须同步更新 `backend/internal/abac/engine.go` 与 `frontend/src/mocks/engine.ts` 并保持双端单测通过；
  - 新增核心种子数据时，同步更新 `backend/internal/service/seed.go` 与 `frontend/src/mocks/fixtures.ts`，保证 `make dev-mock` 始终可零依赖完整演示。

## 4. 新增 ABAC 受控业务资源的标准 SOP

每次新增一个受控业务资源（例如 `contract` 或 `invoice`），严格按以下顺序改动：

1. **定义资源模型（Resource PIP）**：在 `backend/internal/model/<module>.go` 定义 GORM 结构体（嵌入 `TenantModel`），实现 `ToResourceMap() map[string]any` 暴露可供策略判定的属性，并加入 `AutoMigrate`。
2. **编写服务层与行级过滤**：在 `backend/internal/service/` 编写 CRUD 及行级 `List` 方法（调用 `abac.Evaluate` 计算每行 `readable` / `allowed_actions` / `action_decisions`）。
3. **注册资源加载器与 PEP 路由**：在 `backend/internal/handler/` 编写 `<Module>ResourceLoader()`（带租户隔离按 `:id` 加载资源属性字典），并在 `cmd/server/main.go` 为所有端点挂载 `pep("<module>", "<action>", loader)`。
4. **补充种子策略与种子数据**：在 `backend/internal/service/seed.go` 为该资源补充典型 `allow` / `deny` 策略和示例数据，并同步到 `frontend/src/mocks/`。
5. **接入前端 API 与页面**：在 `frontend/src/api/` 补齐类型与请求函数，在页面中使用 `<Can actions={row.allowed_actions} action="...">` 与 `<DecisionTraceBox>` 展示实时决策与 403 溯源。
6. **补齐双端单测**：补充 Go PDP/PEP 单测与前端 Vitest 单测，运行 `make test` 与 `make build` 验证通过。
