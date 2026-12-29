# tinyABAC (极简全栈 ABAC 属性权限冷启动底座)

> 当你发现 RBAC 的角色越建越多（比如“华东区-财务-初级”“华南区-销售-高级”，出现角色爆炸）时，就是上 ABAC 的时候了。

一个面向个人与小团队的极简 Monorepo 全栈模板（React + Vite + Go + Gin + GORM），用于快速冷启动带**多租户 ABAC（基于属性的访问控制）**的管理系统与业务审批应用。

## 与 tinyRBAC 的核心差异

| 维度 | tinyRBAC | tinyABAC |
| :--- | :--- | :--- |
| **授权建模** | 静态角色与权限码（`User -> Role -> Menu/Perm`） | 四维动态属性（`Subject × Resource × Action × Environment`） |
| **多维组合扩展** | 3 大区 × 4 部门 × 4 职级 = 48+ 角色（角色爆炸） | **0 组合角色**，用 `subject.region == resource.region` 等声明式策略一步收敛 |
| **数据行级与数值判定** | 不原生支持，需要硬编码业务 `if/else` | 原生支持金额阈值（`amount <= 10000`）、资源所有权（`owner_id == subject.id`）、数据密级 |
| **环境上下文感知** | 不支持 | 原生采集并判定时间窗（`09:00-18:00`）、内外网（`intranet/external`）、MFA 验证状态 |
| **策略冲突裁决** | 权限并集（仅允许） | 标准 **`deny-overrides`（显式拒绝优先，默认拒绝）**，外网阻断/无 MFA 阻断可一票否决 |
| **可解释性与调试** | 仅返回缺少某权限码 | 每次决策均输出完整 **PDP Decision Trace**，内置可视化**策略模拟沙箱（What-If Lab）** |

## 设计原则（做减法）

- **内置（ABAC 核心底座）**：
  - 标准 **PAP / PDP / PEP / PIP** 四组件闭环，纯 Go 零重型外部依赖策略引擎（`backend/internal/abac/`）
  - 多租户隔离（所有核心表带 `tenant_id`，通过 `model.ScopeTenant` 强制隔离）
  - 双模式认证接口（支持通过 `AUTH_MODE=jwt | session` 切换 JWT 与 Redis Cookie-Session），Token 仅携带最小身份，主体属性由 PIP 按请求实时读取
  - 完整演示业务资源（`Document` 财务报销/合同/密级文档），内置**行级过滤 + 资源级 PEP 拦截 + 决策溯源**
  - 开箱即用的**双租户种子数据**（7 类属性主体 + 14 条典型策略 + 9 份多维单据 + 独立 `acme` 租户）
  - 零后端依赖的**前端内置 Mock 策略引擎**（`make dev-mock`，无需启动 Docker 即可体验完整策略评估、CRUD 与沙箱）
  - 开发期前后端分离热重载，部署期通过 `//go:embed` 打成单二进制文件
- **刻意不包含（按需扩展）**：
  - 不内置支付、消息队列、多标签页缓存、复杂工作流编排器、国际化、主题换肤引擎

## 快速开始

### 方式一：零后端秒级体验（内置前端 Mock 引擎）

```bash
cd frontend && pnpm install
make dev-mock
```

打开浏览器即可用 8 个预置属性账号（如 `east_fin_jr`、`east_fin_sr`、`south_sales_sr`、`hq_director`、`intern`、`admin`、`acme_admin`）直接体验完整 ABAC 策略引擎、策略中心与模拟沙箱。

### 方式二：完整全栈开发（Go + PostgreSQL + Redis + React）

```bash
# 1. 启动本地 PostgreSQL + Redis
make infra

# 2. 并行启动 Go 热重载 (Air) 与 React 开发服 (Vite)
make dev

# 3. 运行前后端单元测试
make test

# 4. 打包前端并编译为 Go 单二进制文件 (输出至 ./bin/app)
make build
```

## 预置种子账号一览

后端启动时自动幂等初始化（与前端 Mock 模式数据完全一致）：

| 租户 | 账号 / 密码 | 主体属性（Subject PIP） | 典型 ABAC 体验点 |
| :--- | :--- | :--- | :--- |
| `default` | `admin` / `admin123` | `security / all / L5 / secret / Admin / MFA` | 管理全部策略与主体；但在外网导出机密单据或关闭 MFA 读绝密单据时仍会被高优先级 `deny` 拦截 |
| `default` | `east_fin_jr` / `demo123` | `finance / east / L1 / internal` | 仅见华东财务单据；可审批 ¥4,800 报销单，审批 ¥38,000 时触发金额阈值拒绝 |
| `default` | `east_fin_sr` / `demo123` | `finance / east / L3 / confidential / MFA` | 可审批 <= ¥50,000 单据、内网导出；顶部切换外网环境后导出立即触发显式拒绝 |
| `default` | `south_sales_sr` / `demo123` | `sales / south / L3 / confidential / MFA` | 跨大区隔离：仅见华南销售单据与公开手册，看不到华东财务单据 |
| `default` | `north_eng_mid` / `demo123` | `engineering / north / L2 / internal / MFA` | 部门与大区联合隔离 |
| `default` | `hq_director` / `demo123` | `finance / all / L4 / secret / MFA` | 跨大区审批任意金额财务单据；切换至 22:00 非工作时间后审批被时间窗策略拦截 |
| `default` | `intern` / `demo123` | `sales / east / L0 / public` | 仅见公开手册，但凭借 `resource.owner_id == subject.id` 可编辑/删除本人草稿 |
| `acme` | `acme_admin` / `admin123` | `Acme 独立租户管理员` | 验证多租户数据与策略完全隔离 |

## 目录约定

- `backend/internal/abac/`：纯 Go PDP 策略决策引擎（支持 `eq/neq/gt/gte/lt/lte/in/not_in/contains`、`value_ref` 跨属性引用、`AND/OR`、`deny-overrides`、完整 `Decision` 追踪）
- `backend/internal/model/`：多租户四维核心模型（`Tenant`、`User`、`Policy`、`Document`）与 JSONB 自定义类型
- `backend/internal/middleware/`：双模式认证中间件 + `RequireABAC` PEP 执行点中间件 + `CollectEnv` 环境属性采集器
- `backend/internal/service/`：三层业务逻辑、行级过滤、策略沙箱与幂等种子数据（`seed.go`）
- `backend/internal/handler/`：统一 JSON 响应 HTTP 处理器（403 自动返回 `decision` 溯源明细）
- `frontend/src/mocks/`：与后端完全对齐的 TypeScript PDP 引擎、种子数据 Fixtures 与状态化内存 Mock 服务
- `AGENTS.md`：给 AI 编程工具看的 ABAC 模板库开发 SOP 与新增受控资源标准步骤

## 冷启动新项目 Checklist

1. 点击 GitHub `Use this template` 创建新仓库
2. 全局替换 `go.mod` 模块名与 `docker-compose.yml` / `.env.example` 中的容器及数据库名
3. 配置 `.env`（选择 `AUTH_MODE=jwt` 或 `session`，生产环境务必设置 `APP_ENV=production` 以关闭 `X-ABAC-Env-*` 模拟头）
4. 按 `AGENTS.md` 中的 ABAC SOP 规范，替换或新增你的业务受控资源与初始策略
