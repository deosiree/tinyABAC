import { useQueryClient } from '@tanstack/react-query';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/auth';

const DEPT_LABEL: Record<string, string> = {
  finance: '财务',
  sales: '销售',
  engineering: '研发',
  security: '安全',
  general: '综合',
};

const REGION_LABEL: Record<string, string> = {
  east: '华东',
  south: '华南',
  north: '华北',
  all: '全大区',
};

const CLEARANCE_LABEL: Record<string, string> = {
  public: '公开',
  internal: '内部',
  confidential: '机密',
  secret: '绝密',
};

interface NavItem {
  label: string;
  to: string;
  cap: string;
  badge?: string;
}

const NAV_ITEMS: NavItem[] = [
  { label: '仪表盘', to: '/dashboard', cap: 'dashboard:view' },
  { label: '受控业务单据', to: '/documents', cap: 'document:list', badge: 'PEP' },
  { label: 'ABAC 策略中心', to: '/policies', cap: 'policy:read', badge: 'PAP' },
  { label: '策略模拟沙箱', to: '/simulator', cap: 'simulator:use', badge: 'PDP' },
  { label: '主体与属性管理', to: '/users', cap: 'user:read', badge: 'PIP' },
];

export function AdminLayout() {
  const queryClient = useQueryClient();
  const { user, capabilities, env, mockMode, envOverride, updateEnvOverride, logout } = useAuthStore();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    queryClient.clear();
    navigate('/login', { replace: true });
  };

  const applyEnvChange = async (patch: Partial<typeof envOverride>) => {
    const next = { ...envOverride, ...patch };
    await updateEnvOverride(next);
    await queryClient.invalidateQueries();
  };

  return (
    <div style={{ display: 'flex', minHeight: '100vh' }}>
      <aside
        style={{
          width: 232,
          flexShrink: 0,
          position: 'sticky',
          top: 0,
          height: '100vh',
          overflowY: 'auto',
          background: '#ffffff',
          borderRight: '1px solid #e2e8f0',
          padding: 12,
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        <div style={{ padding: '8px 12px 12px', borderBottom: '1px solid #f1f5f9', marginBottom: 6 }}>
          <div style={{ fontWeight: 700, fontSize: 17, color: '#0f172a' }}>tinyABAC</div>
          <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
            属性权限底座 · {mockMode ? '本地 Mock 模式' : '后端 API 模式'}
          </div>
        </div>

        <nav style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {NAV_ITEMS.filter((item) => capabilities.includes(item.cap)).map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              style={({ isActive }) => ({
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '9px 12px',
                borderRadius: 6,
                textDecoration: 'none',
                fontSize: 14,
                color: isActive ? '#0f172a' : '#334155',
                background: isActive ? '#e2e8f0' : 'transparent',
                fontWeight: isActive ? 600 : 400,
              })}
            >
              <span>{item.label}</span>
              {item.badge && (
                <span
                  style={{
                    fontSize: 10,
                    padding: '1px 6px',
                    borderRadius: 4,
                    background: '#f1f5f9',
                    color: '#475569',
                    fontWeight: 600,
                  }}
                >
                  {item.badge}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        {user && (
          <div
            style={{
              marginTop: 'auto',
              padding: 10,
              borderRadius: 8,
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              fontSize: 12,
              color: '#475569',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <div style={{ fontWeight: 600, color: '#0f172a' }}>当前主体属性 (Subject)</div>
            <div>部门：{DEPT_LABEL[user.department] || user.department}</div>
            <div>大区：{REGION_LABEL[user.region] || user.region}</div>
            <div>职级：L{user.level} · 密级：{CLEARANCE_LABEL[user.clearance] || user.clearance}</div>
            <div>管理员：{user.is_admin ? '是' : '否'} · MFA：{user.mfa_enabled ? '已启用' : '未启用'}</div>
          </div>
        )}
      </aside>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <header
          style={{
            minHeight: 54,
            background: '#ffffff',
            borderBottom: '1px solid #e2e8f0',
            padding: '8px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          {/* 实时环境属性模拟条（Environment PIP） */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 12 }}>
            <span style={{ fontWeight: 600, color: '#334155' }}>环境上下文 (Env PIP):</span>
            <label style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer', color: '#475569' }}>
              <input
                type="checkbox"
                checked={envOverride.enabled}
                onChange={(e) => void applyEnvChange({ enabled: e.target.checked })}
              />
              模拟覆盖
            </label>

            {envOverride.enabled ? (
              <>
                <select
                  aria-label="模拟时段"
                  value={envOverride.hour}
                  onChange={(e) => void applyEnvChange({ hour: Number(e.target.value) })}
                  style={{ padding: '4px 6px', borderRadius: 4, border: '1px solid #cbd5e1', fontSize: 12 }}
                >
                  <option value={10}>10:00（工作时间）</option>
                  <option value={15}>15:00（工作时间）</option>
                  <option value={22}>22:00（非工作时间）</option>
                  <option value={3}>03:00（凌晨非工作时间）</option>
                </select>
                <select
                  aria-label="模拟网络"
                  value={envOverride.network}
                  onChange={(e) =>
                    void applyEnvChange({ network: e.target.value as 'intranet' | 'external' })
                  }
                  style={{ padding: '4px 6px', borderRadius: 4, border: '1px solid #cbd5e1', fontSize: 12 }}
                >
                  <option value="intranet">intranet（公司内网）</option>
                  <option value="external">external（外部公网）</option>
                </select>
                <label style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={envOverride.mfa_verified}
                    onChange={(e) => void applyEnvChange({ mfa_verified: e.target.checked })}
                  />
                  MFA 已验证
                </label>
              </>
            ) : (
              <span style={{ color: '#64748b' }}>
                {env ? `${env.hour}:00 · ${env.network} · MFA=${env.mfa_verified ? '通过' : '未通过'}` : '默认实时采集'}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span
              style={{
                fontSize: 11,
                padding: '2px 8px',
                borderRadius: 999,
                background: mockMode ? '#fef3c7' : '#e0f2fe',
                color: mockMode ? '#92400e' : '#0369a1',
                fontWeight: 600,
              }}
            >
              Tenant #{user?.tenant_id} · {mockMode ? 'Mock' : 'Live API'}
            </span>
            <span style={{ fontSize: 14, fontWeight: 500 }}>{user?.nickname || user?.username}</span>
            <button
              type="button"
              onClick={handleLogout}
              style={{
                padding: '6px 12px',
                borderRadius: 6,
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                cursor: 'pointer',
                fontSize: 13,
              }}
            >
              切换账号
            </button>
          </div>
        </header>

        <main style={{ flex: 1, padding: 24, overflowX: 'auto' }}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
