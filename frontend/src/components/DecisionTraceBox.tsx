import type { Decision } from '../api/abac';

interface DecisionTraceBoxProps {
  title?: string;
  decision: Decision;
  onClose?: () => void;
}

export function DecisionTraceBox({ title = 'PDP 策略决策追踪', decision, onClose }: DecisionTraceBoxProps) {
  const isAllow = decision.allowed;
  const badgeBg = isAllow ? '#dcfce7' : '#fee2e2';
  const badgeColor = isAllow ? '#166534' : '#991b1b';

  return (
    <div
      style={{
        background: '#ffffff',
        border: `1px solid ${isAllow ? '#86efac' : '#fca5a5'}`,
        borderRadius: 10,
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 15 }}>{title}</strong>
          <span
            style={{
              padding: '2px 10px',
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 700,
              background: badgeBg,
              color: badgeColor,
            }}
          >
            {isAllow ? 'ALLOW · 允许' : decision.effect === 'deny' ? 'EXPLICIT DENY · 显式拒绝' : 'DEFAULT DENY · 默认拒绝'}
          </span>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '4px 10px',
              fontSize: 12,
              borderRadius: 6,
              border: '1px solid #cbd5e1',
              background: '#fff',
              cursor: 'pointer',
            }}
          >
            关闭
          </button>
        )}
      </div>

      <div style={{ fontSize: 13, color: '#334155', background: '#f8fafc', padding: '8px 12px', borderRadius: 6 }}>
        <strong>裁决结论：</strong>
        {decision.reason}
      </div>

      {decision.evaluations.length === 0 ? (
        <div style={{ fontSize: 12, color: '#64748b' }}>当前资源与动作未匹配到任何已启用的候选策略。</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>
            候选策略逐条求值明细（按优先级从高到低，deny-overrides）：
          </div>
          {decision.evaluations.map((ev) => (
            <div
              key={`${ev.policy_id}-${ev.policy_code}`}
              style={{
                border: '1px solid #e2e8f0',
                borderRadius: 8,
                padding: '10px 12px',
                background: ev.matched ? (ev.effect === 'deny' ? '#fef2f2' : '#f0fdf4') : '#ffffff',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, gap: 8 }}>
                <div>
                  <span
                    style={{
                      display: 'inline-block',
                      padding: '1px 6px',
                      borderRadius: 4,
                      fontSize: 11,
                      fontWeight: 700,
                      marginRight: 6,
                      background: ev.effect === 'deny' ? '#fee2e2' : '#dbeafe',
                      color: ev.effect === 'deny' ? '#991b1b' : '#1e40af',
                    }}
                  >
                    {ev.effect.toUpperCase()}
                  </span>
                  <strong>{ev.policy_name}</strong>{' '}
                  <code style={{ fontSize: 12, color: '#64748b' }}>{ev.policy_code}</code>
                </div>
                <div style={{ fontSize: 12, color: '#475569' }}>
                  P{ev.priority} · {ev.condition_logic} ·{' '}
                  <strong style={{ color: ev.matched ? '#15803d' : '#94a3b8' }}>
                    {ev.matched ? '命中' : '未命中'}
                  </strong>
                </div>
              </div>

              {ev.condition_traces.length > 0 && (
                <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {ev.condition_traces.map((ct, idx) => (
                    <div
                      key={`${ct.field}-${idx}`}
                      style={{
                        fontSize: 12,
                        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                        color: ct.matched ? '#166534' : '#64748b',
                        display: 'flex',
                        gap: 6,
                        flexWrap: 'wrap',
                      }}
                    >
                      <span>{ct.matched ? '✓' : '✗'}</span>
                      <span>{ct.field}</span>
                      <span style={{ color: '#0f172a', fontWeight: 600 }}>{ct.operator}</span>
                      <span>
                        {ct.value_ref ? `${ct.value_ref}(${JSON.stringify(ct.expected)})` : JSON.stringify(ct.expected)}
                      </span>
                      <span style={{ color: '#94a3b8' }}>| 实际值: {JSON.stringify(ct.actual)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
