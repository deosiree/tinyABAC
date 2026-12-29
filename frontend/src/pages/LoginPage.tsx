import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { DEMO_ACCOUNTS } from '../mocks/fixtures';
import { useAuthStore } from '../stores/auth';

export function LoginPage() {
  const { login, mockMode, toggleMockMode } = useAuthStore();
  const navigate = useNavigate();

  const [tenantCode, setTenantCode] = useState('default');
  const [username, setUsername] = useState('east_fin_jr');
  const [password, setPassword] = useState('demo123');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(tenantCode.trim(), username.trim(), password);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败');
    } finally {
      setLoading(false);
    }
  };

  const fillAccount = (t: string, u: string, p: string) => {
    setTenantCode(t);
    setUsername(u);
    setPassword(p);
    setError('');
  };

  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <div
        style={{
          width: '100%',
          maxWidth: 880,
          display: 'grid',
          gridTemplateColumns: 'minmax(300px, 360px) 1fr',
          gap: 20,
          alignItems: 'start',
        }}
      >
        <form
          onSubmit={handleSubmit}
          style={{
            background: '#ffffff',
            padding: 24,
            borderRadius: 12,
            border: '1px solid #e2e8f0',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: 22 }}>登录 tinyABAC</h2>
            <p style={{ margin: '6px 0 0', fontSize: 12, color: '#64748b', lineHeight: 1.5 }}>
              基于属性（主体 × 资源 × 操作 × 环境）的极简动态权限模板底座，告别 RBAC 角色爆炸。
            </p>
          </div>

          {/* 运行模式切换：真实后端 vs 零依赖 Mock 引擎 */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '8px 10px',
              borderRadius: 8,
              background: mockMode ? '#fffbeb' : '#f8fafc',
              border: `1px solid ${mockMode ? '#fde68a' : '#e2e8f0'}`,
              fontSize: 12,
            }}
          >
            <span>
              数据源：<strong>{mockMode ? '本地 Mock 引擎（免后端）' : 'Go 后端 API'}</strong>
            </span>
            <button
              type="button"
              onClick={() => toggleMockMode(!mockMode)}
              style={{
                padding: '3px 8px',
                fontSize: 11,
                borderRadius: 4,
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              切换为{mockMode ? '后端 API' : '本地 Mock'}
            </button>
          </div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
            租户编码
            <input
              value={tenantCode}
              onChange={(e) => setTenantCode(e.target.value)}
              required
              style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
            用户名
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
            密码
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
            />
          </label>

          {error && <div style={{ color: '#dc2626', fontSize: 13 }}>{error}</div>}

          <button
            type="submit"
            disabled={loading}
            style={{
              padding: '10px 12px',
              borderRadius: 6,
              border: 'none',
              background: '#0f172a',
              color: '#ffffff',
              fontWeight: 600,
              cursor: loading ? 'not-allowed' : 'pointer',
            }}
          >
            {loading ? '登录中...' : '登录'}
          </button>
        </form>

        {/* 种子主体账号一键填充（展示不同多维属性组合） */}
        <div
          style={{
            background: '#ffffff',
            padding: 20,
            borderRadius: 12,
            border: '1px solid #e2e8f0',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>种子主体账号（一键填充体验属性权限差异）</div>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
              无需创建「华东区-财务-初级」「华南区-销售-高级」等组合角色，全部权限由用户属性 + 策略引擎实时裁决。
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8 }}>
            {DEMO_ACCOUNTS.map((acc) => {
              const selected = tenantCode === acc.tenantCode && username === acc.username;
              return (
                <button
                  key={`${acc.tenantCode}-${acc.username}`}
                  type="button"
                  onClick={() => fillAccount(acc.tenantCode, acc.username, acc.password)}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: `1px solid ${selected ? '#0f172a' : '#e2e8f0'}`,
                    background: selected ? '#f1f5f9' : '#f8fafc',
                    cursor: 'pointer',
                    textAlign: 'left',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                    <span style={{ fontWeight: 600, fontSize: 13, color: '#0f172a' }}>{acc.label}</span>
                    <code style={{ fontSize: 11, color: '#64748b' }}>{acc.username}</code>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {acc.badges.map((b) => (
                      <span
                        key={b}
                        style={{
                          fontSize: 10,
                          padding: '1px 6px',
                          borderRadius: 4,
                          background: '#e2e8f0',
                          color: '#334155',
                          fontWeight: 500,
                        }}
                      >
                        {b}
                      </span>
                    ))}
                  </div>
                  <div style={{ fontSize: 11, color: '#64748b', lineHeight: 1.4 }}>{acc.desc}</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
