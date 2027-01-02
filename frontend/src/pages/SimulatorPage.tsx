import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  fetchDocumentsApi,
  fetchUsersApi,
  simulateAbacApi,
  type SimulateResult,
} from '../api/abac';
import { DecisionTraceBox } from '../components/DecisionTraceBox';
import { SIMULATOR_PRESETS, type SimulatorPreset } from '../mocks/fixtures';
import { useAuthStore } from '../stores/auth';

export function SimulatorPage() {
  const currentUser = useAuthStore((s) => s.user);
  const capabilities = useAuthStore((s) => s.capabilities);

  const { data: users = [] } = useQuery({
    queryKey: ['users'],
    queryFn: fetchUsersApi,
    enabled: capabilities.includes('user:read'),
  });

  const { data: docsRes } = useQuery({
    queryKey: ['documents', true],
    queryFn: () => fetchDocumentsApi(true),
  });
  const docs = docsRes?.items || [];

  const [subjectDept, setSubjectDept] = useState(currentUser?.department || 'finance');
  const [subjectRegion, setSubjectRegion] = useState(currentUser?.region || 'east');
  const [subjectLevel, setSubjectLevel] = useState(currentUser?.level ?? 1);
  const [subjectId, setSubjectId] = useState(currentUser?.id ?? 2);
  const [subjectIsAdmin, setSubjectIsAdmin] = useState(Boolean(currentUser?.is_admin));

  const [resourceType, setResourceType] = useState('document');
  const [action, setAction] = useState('approve');
  const [resDocType, setResDocType] = useState('expense');
  const [resDept, setResDept] = useState('finance');
  const [resRegion, setResRegion] = useState('east');
  const [resClassification, setResClassification] = useState('internal');
  const [resAmount, setResAmount] = useState(4800);
  const [resStatus, setResStatus] = useState('pending');
  const [resOwnerId, setResOwnerId] = useState(2);

  const [envHour, setEnvHour] = useState(10);
  const [envNetwork, setEnvNetwork] = useState<'intranet' | 'external'>('intranet');
  const [envMfa, setEnvMfa] = useState(true);

  const [result, setResult] = useState<SimulateResult | null>(null);
  const [errMsg, setErrMsg] = useState('');

  const simulateMutation = useMutation({
    mutationFn: simulateAbacApi,
    onSuccess: (res) => {
      setResult(res);
      setErrMsg('');
    },
    onError: (err) => {
      setErrMsg(err instanceof Error ? err.message : '模拟失败');
    },
  });

  const runSimulation = (override?: {
    subject: Record<string, unknown>;
    resource_type: string;
    resource: Record<string, unknown>;
    action: string;
    env: Record<string, unknown>;
  }) => {
    const payload = override || {
      subject: {
        id: subjectId,
        department: subjectDept,
        region: subjectRegion,
        level: subjectLevel,
        is_admin: subjectIsAdmin,
      },
      resource_type: resourceType,
      resource: {
        type: resDocType,
        department: resDept,
        region: resRegion,
        classification: resClassification,
        amount: resAmount,
        status: resStatus,
        owner_id: resOwnerId,
      },
      action,
      env: {
        hour: envHour,
        network: envNetwork,
        mfa_verified: envMfa,
      },
    };
    simulateMutation.mutate(payload);
  };

  const applyPreset = (preset: SimulatorPreset) => {
    const matchedUser = users.find((u) => u.username === preset.username);
    const matchedDoc = docs.find((d) => d.title.includes(preset.documentTitleKeyword));

    const nextSub = matchedUser
      ? {
          id: matchedUser.id,
          department: matchedUser.department,
          region: matchedUser.region,
          level: matchedUser.level,
          is_admin: matchedUser.is_admin,
        }
      : presetToFallbackSubject(preset.username);

    const nextRes = matchedDoc
      ? {
          type: matchedDoc.doc_type,
          department: matchedDoc.department,
          region: matchedDoc.region,
          classification: matchedDoc.classification,
          amount: matchedDoc.amount,
          status: matchedDoc.status,
          owner_id: matchedDoc.owner_id,
        }
      : presetToFallbackResource(preset.id);

    setSubjectId(Number(nextSub.id));
    setSubjectDept(String(nextSub.department));
    setSubjectRegion(String(nextSub.region));
    setSubjectLevel(Number(nextSub.level));
    setSubjectIsAdmin(Boolean(nextSub.is_admin));

    setResourceType('document');
    setAction(preset.action);
    setResDocType(String(nextRes.type));
    setResDept(String(nextRes.department));
    setResRegion(String(nextRes.region));
    setResClassification(String(nextRes.classification));
    setResAmount(Number(nextRes.amount));
    setResStatus(String(nextRes.status));
    setResOwnerId(Number(nextRes.owner_id));

    setEnvHour(preset.env.hour);
    setEnvNetwork(preset.env.network);
    setEnvMfa(preset.env.mfa_verified);

    runSimulation({
      subject: nextSub,
      resource_type: 'document',
      resource: nextRes,
      action: preset.action,
      env: preset.env,
    });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    runSimulation();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1120 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 22 }}>PDP 策略模拟沙箱（What-If Lab）</h1>
        <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
          任意组合 Subject / Resource / Action / Environment 属性，实时验证当前租户的 ABAC 策略并输出逐条条件溯源。
        </div>
      </div>

      {/* 一键预设 ABAC 经典测试场景 */}
      <div style={{ background: '#ffffff', padding: 14, borderRadius: 10, border: '1px solid #e2e8f0' }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>一键运行经典 ABAC 验证场景：</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 8 }}>
          {SIMULATOR_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p)}
              style={{
                textAlign: 'left',
                padding: '9px 11px',
                borderRadius: 8,
                border: '1px solid #e2e8f0',
                background: '#f8fafc',
                cursor: 'pointer',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span style={{ fontWeight: 600, fontSize: 12, color: '#0f172a' }}>{p.title}</span>
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    padding: '1px 6px',
                    borderRadius: 4,
                    background: p.expected === 'ALLOW' ? '#dcfce7' : '#fee2e2',
                    color: p.expected === 'ALLOW' ? '#166534' : '#991b1b',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  预期 {p.expected}
                </span>
              </div>
              <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>{p.desc}</div>
            </button>
          ))}
        </div>
      </div>

      {/* 四维属性输入面板 */}
      <form
        onSubmit={handleSubmit}
        style={{
          background: '#ffffff',
          padding: 16,
          borderRadius: 10,
          border: '1px solid #e2e8f0',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
          gap: 16,
        }}
      >
        {/* 1. Subject */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontWeight: 700, fontSize: 13 }}>1. 主体属性 (Subject)</div>
          <label style={{ fontSize: 12 }}>
            主体 ID
            <input
              type="number"
              value={subjectId}
              onChange={(e) => setSubjectId(Number(e.target.value))}
              style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 3, boxSizing: 'border-box' }}
            />
          </label>
          <label style={{ fontSize: 12 }}>
            部门 (subject.department)
            <select
              value={subjectDept}
              onChange={(e) => setSubjectDept(e.target.value)}
              style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 3 }}
            >
              <option value="finance">finance</option>
              <option value="sales">sales</option>
              <option value="engineering">engineering</option>
              <option value="security">security</option>
              <option value="general">general</option>
            </select>
          </label>
          <label style={{ fontSize: 12 }}>
            大区 (subject.region)
            <select
              value={subjectRegion}
              onChange={(e) => setSubjectRegion(e.target.value)}
              style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 3 }}
            >
              <option value="east">east</option>
              <option value="south">south</option>
              <option value="north">north</option>
              <option value="all">all</option>
            </select>
          </label>
          <label style={{ fontSize: 12 }}>
            职级 (subject.level: 0-5)
            <input
              type="number"
              min={0}
              max={5}
              value={subjectLevel}
              onChange={(e) => setSubjectLevel(Number(e.target.value))}
              style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 3, boxSizing: 'border-box' }}
            />
          </label>
          <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={subjectIsAdmin}
              onChange={(e) => setSubjectIsAdmin(e.target.checked)}
            />
            subject.is_admin
          </label>
        </div>

        {/* 2. Resource */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontWeight: 700, fontSize: 13 }}>2. 资源属性 (Resource)</div>
          <label style={{ fontSize: 12 }}>
            单据类型 (resource.type)
            <select
              value={resDocType}
              onChange={(e) => setResDocType(e.target.value)}
              style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 3 }}
            >
              <option value="expense">expense</option>
              <option value="contract">contract</option>
              <option value="report">report</option>
            </select>
          </label>
          <label style={{ fontSize: 12 }}>
            资源部门 (resource.department)
            <select
              value={resDept}
              onChange={(e) => setResDept(e.target.value)}
              style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 3 }}
            >
              <option value="finance">finance</option>
              <option value="sales">sales</option>
              <option value="engineering">engineering</option>
              <option value="general">general</option>
            </select>
          </label>
          <label style={{ fontSize: 12 }}>
            资源大区 (resource.region)
            <select
              value={resRegion}
              onChange={(e) => setResRegion(e.target.value)}
              style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 3 }}
            >
              <option value="east">east</option>
              <option value="south">south</option>
              <option value="north">north</option>
              <option value="all">all</option>
            </select>
          </label>
          <label style={{ fontSize: 12 }}>
            密级 (resource.classification)
            <select
              value={resClassification}
              onChange={(e) => setResClassification(e.target.value)}
              style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 3 }}
            >
              <option value="public">public</option>
              <option value="internal">internal</option>
              <option value="confidential">confidential</option>
              <option value="secret">secret</option>
            </select>
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <label style={{ fontSize: 12 }}>
              金额 (amount)
              <input
                type="number"
                value={resAmount}
                onChange={(e) => setResAmount(Number(e.target.value))}
                style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 3, boxSizing: 'border-box' }}
              />
            </label>
            <label style={{ fontSize: 12 }}>
              创建者 ID
              <input
                type="number"
                value={resOwnerId}
                onChange={(e) => setResOwnerId(Number(e.target.value))}
                style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 3, boxSizing: 'border-box' }}
              />
            </label>
          </div>
          <label style={{ fontSize: 12 }}>
            状态 (resource.status)
            <select
              value={resStatus}
              onChange={(e) => setResStatus(e.target.value)}
              style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 3 }}
            >
              <option value="draft">draft</option>
              <option value="pending">pending</option>
              <option value="approved">approved</option>
            </select>
          </label>
        </div>

        {/* 3. Action & Env */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontWeight: 700, fontSize: 13 }}>3. 动作与环境 (Action & Env)</div>
          <label style={{ fontSize: 12 }}>
            资源类型 (resource_type)
            <select
              value={resourceType}
              onChange={(e) => setResourceType(e.target.value)}
              style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 3 }}
            >
              <option value="document">document</option>
              <option value="policy">policy</option>
              <option value="user">user</option>
            </select>
          </label>
          <label style={{ fontSize: 12 }}>
            操作动作 (action)
            <select
              value={action}
              onChange={(e) => setAction(e.target.value)}
              style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 3 }}
            >
              <option value="read">read</option>
              <option value="create">create</option>
              <option value="update">update</option>
              <option value="approve">approve</option>
              <option value="export">export</option>
              <option value="delete">delete</option>
              <option value="manage">manage</option>
            </select>
          </label>
          <label style={{ fontSize: 12 }}>
            时段 (env.hour: 0-23)
            <input
              type="number"
              min={0}
              max={23}
              value={envHour}
              onChange={(e) => setEnvHour(Number(e.target.value))}
              style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 3, boxSizing: 'border-box' }}
            />
          </label>
          <label style={{ fontSize: 12 }}>
            网络区域 (env.network)
            <select
              value={envNetwork}
              onChange={(e) => setEnvNetwork(e.target.value as 'intranet' | 'external')}
              style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 3 }}
            >
              <option value="intranet">intranet（内网）</option>
              <option value="external">external（外网）</option>
            </select>
          </label>
          <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={envMfa}
              onChange={(e) => setEnvMfa(e.target.checked)}
            />
            env.mfa_verified（已完成 MFA）
          </label>

          <button
            type="submit"
            disabled={simulateMutation.isPending}
            style={{
              marginTop: 'auto',
              padding: '10px 14px',
              borderRadius: 6,
              border: 'none',
              background: '#0f172a',
              color: '#ffffff',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {simulateMutation.isPending ? '评估中...' : '执行 PDP 策略评估'}
          </button>
        </div>
      </form>

      {errMsg && <div style={{ color: '#dc2626', fontSize: 13 }}>{errMsg}</div>}

      {result && <DecisionTraceBox title="PDP 沙箱裁决结果" decision={result.decision} />}
    </div>
  );
}

function presetToFallbackSubject(username: string): Record<string, unknown> {
  switch (username) {
    case 'east_fin_jr':
      return { id: 2, department: 'finance', region: 'east', level: 1, is_admin: false };
    case 'east_fin_sr':
      return { id: 3, department: 'finance', region: 'east', level: 3, is_admin: false };
    case 'hq_director':
      return { id: 6, department: 'finance', region: 'all', level: 4, is_admin: false };
    case 'intern':
      return { id: 7, department: 'sales', region: 'east', level: 0, is_admin: false };
    default:
      return { id: 1, department: 'security', region: 'all', level: 5, is_admin: true };
  }
}

function presetToFallbackResource(presetId: string): Record<string, unknown> {
  switch (presetId) {
    case 'jr-approve-small':
      return { type: 'expense', department: 'finance', region: 'east', classification: 'internal', amount: 4800, status: 'pending', owner_id: 2 };
    case 'jr-approve-over-limit':
    case 'sr-export-external-deny':
      return { type: 'expense', department: 'finance', region: 'east', classification: 'confidential', amount: 38000, status: 'pending', owner_id: 3 };
    case 'director-after-hours-deny':
    case 'secret-no-mfa-deny':
      return { type: 'expense', department: 'finance', region: 'east', classification: 'secret', amount: 280000, status: 'pending', owner_id: 6 };
    default:
      return { type: 'contract', department: 'sales', region: 'east', classification: 'internal', amount: 12000, status: 'draft', owner_id: 7 };
  }
}
