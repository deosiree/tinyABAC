import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../stores/auth';

interface RequireCapProps {
  cap: string;
  children: ReactNode;
}

export function RequireCap({ cap, children }: RequireCapProps) {
  const capabilities = useAuthStore((s) => s.capabilities);

  if (!capabilities.includes(cap)) {
    return (
      <div
        style={{
          background: '#ffffff',
          padding: 32,
          borderRadius: 10,
          border: '1px solid #e2e8f0',
          maxWidth: 520,
        }}
      >
        <div style={{ fontSize: 32, fontWeight: 700, color: '#dc2626' }}>403</div>
        <h2 style={{ margin: '8px 0', fontSize: 18 }}>ABAC 策略未授权访问此模块</h2>
        <p style={{ margin: '0 0 16px', fontSize: 14, color: '#64748b' }}>
          当前主体属性与环境上下文未满足 <code>{cap}</code> 能力策略。你可以前往「策略模拟沙箱」查看具体拒绝原因。
        </p>
        <div style={{ display: 'flex', gap: 10 }}>
          <Link
            to="/dashboard"
            style={{
              display: 'inline-block',
              padding: '8px 14px',
              borderRadius: 6,
              background: '#0f172a',
              color: '#ffffff',
              textDecoration: 'none',
              fontSize: 13,
            }}
          >
            返回仪表盘
          </Link>
          <Link
            to="/simulator"
            style={{
              display: 'inline-block',
              padding: '8px 14px',
              borderRadius: 6,
              border: '1px solid #cbd5e1',
              color: '#0f172a',
              textDecoration: 'none',
              fontSize: 13,
            }}
          >
            打开策略沙箱
          </Link>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
