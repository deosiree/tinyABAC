import { Link } from 'react-router-dom';
import { Can } from '../components/Can';
import { useAuthStore } from '../stores/auth';

export function DashboardPage() {
  const { user, capabilities, env } = useAuthStore();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 1040 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 22 }}>ABAC 权限工作台</h1>
        <p style={{ margin: '6px 0 0', fontSize: 13, color: '#64748b' }}>
          所有页面能力、单据行级可见性与敏感操作（审批/导出/删除）均由四维属性策略引擎实时裁决。
        </p>
      </div>

      {/* 对比卡片：ABAC vs RBAC 角色爆炸 */}
      <div
        style={{
          background: '#0f172a',
          color: '#f8fafc',
          padding: 18,
          borderRadius: 10,
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: 14,
        }}
      >
        <div>
          <div style={{ fontSize: 12, color: '#94a3b8' }}>传统 RBAC 角色爆炸</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>3 大区 × 4 部门 × 4 职级 = 48+ 角色</div>
          <div style={{ fontSize: 12, color: '#cbd5e1', marginTop: 4 }}>
            每加一个大区、金额档位或密级，角色数量成倍膨胀，且无法处理「仅内网」「工作时间」「仅创建者草稿」等动态条件。
          </div>
        </div>
        <div>
          <div style={{ fontSize: 12, color: '#38bdf8' }}>tinyABAC 属性策略方案</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>0 组合角色 · 14 条声明式策略</div>
          <div style={{ fontSize: 12, color: '#cbd5e1', marginTop: 4 }}>
            用 <code>subject.region == resource.region</code> 与 <code>deny-overrides</code> 一步搞定跨大区隔离、金额阶梯审批、外网阻断与时间窗控制。
          </div>
        </div>
      </div>

      {/* 当前主体属性与实时环境上下文 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
        <div style={{ background: '#ffffff', padding: 16, borderRadius: 10, border: '1px solid #e2e8f0' }}>
          <h3 style={{ margin: '0 0 10px', fontSize: 15 }}>主体属性（Subject PIP）</h3>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 13 }}>
            <div>用户名：<strong>{user?.username}</strong></div>
            <div>昵称：<strong>{user?.nickname}</strong></div>
            <div>部门：<code>{user?.department}</code></div>
            <div>大区：<code>{user?.region}</code></div>
            <div>职级：<code>L{user?.level}</code></div>
            <div>密级：<code>{user?.clearance}</code></div>
            <div>管理员：<code>{String(user?.is_admin)}</code></div>
            <div>MFA：<code>{String(user?.mfa_enabled)}</code></div>
          </div>
          {user?.attributes && Object.keys(user.attributes).length > 0 && (
            <div style={{ marginTop: 10, fontSize: 12, color: '#64748b' }}>
              扩展属性：<code>{JSON.stringify(user.attributes)}</code>
            </div>
          )}
        </div>

        <div style={{ background: '#ffffff', padding: 16, borderRadius: 10, border: '1px solid #e2e8f0' }}>
          <h3 style={{ margin: '0 0 10px', fontSize: 15 }}>环境属性（Environment PIP）</h3>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 13 }}>
            <div>当前时段：<code>{env ? `${env.hour}:00` : '-'}</code></div>
            <div>网络区域：<code>{env?.network || '-'}</code></div>
            <div>MFA 会话：<code>{env ? String(env.mfa_verified) : '-'}</code></div>
            <div>来源 IP：<code>{env?.ip || '-'}</code></div>
          </div>
          <div style={{ marginTop: 10, fontSize: 12, color: '#64748b' }}>
            提示：勾选顶部「环境上下文 → 模拟覆盖」，可即时切换外网 / 22:00 非工作时间 / 未验证 MFA，观察所有页面策略实时联动。
          </div>
        </div>
      </div>

      {/* 动态能力矩阵与快捷入口 */}
      <div style={{ background: '#ffffff', padding: 16, borderRadius: 10, border: '1px solid #e2e8f0' }}>
        <h3 style={{ margin: '0 0 10px', fontSize: 15 }}>当前会话动态能力（由 ABAC 策略实时推导）</h3>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
          {capabilities.map((cap) => (
            <span
              key={cap}
              style={{
                padding: '3px 10px',
                borderRadius: 999,
                background: '#f1f5f9',
                border: '1px solid #cbd5e1',
                fontSize: 12,
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              }}
            >
              {cap}
            </span>
          ))}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <Link
            to="/documents"
            style={{
              padding: '8px 14px',
              borderRadius: 6,
              background: '#0f172a',
              color: '#ffffff',
              textDecoration: 'none',
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            前往受控业务单据（体验行级与金额/环境拦截）
          </Link>
          <Link
            to="/simulator"
            style={{
              padding: '8px 14px',
              borderRadius: 6,
              border: '1px solid #cbd5e1',
              color: '#0f172a',
              textDecoration: 'none',
              fontSize: 13,
            }}
          >
            打开 PDP 策略模拟沙箱
          </Link>
          <Can cap="policy:read">
            <Link
              to="/policies"
              style={{
                padding: '8px 14px',
                borderRadius: 6,
                border: '1px solid #cbd5e1',
                color: '#0f172a',
                textDecoration: 'none',
                fontSize: 13,
              }}
            >
              查看 ABAC 策略中心
            </Link>
          </Can>
        </div>
      </div>
    </div>
  );
}
