import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  createPolicyApi,
  deletePolicyApi,
  fetchPoliciesApi,
  updatePolicyApi,
  type PolicyCondition,
  type PolicyItem,
  type PolicyPayload,
} from '../api/abac';
import { Can } from '../components/Can';

interface ConditionDraft {
  field: string;
  operator: PolicyCondition['operator'];
  mode: 'value' | 'value_ref';
  rawValue: string;
  valueRef: string;
}

interface PolicyFormState {
  code: string;
  name: string;
  description: string;
  effect: 'allow' | 'deny';
  priority: number;
  resource_type: string;
  actionsText: string;
  condition_logic: 'AND' | 'OR';
  enabled: boolean;
  conditions: ConditionDraft[];
}

const emptyForm: PolicyFormState = {
  code: '',
  name: '',
  description: '',
  effect: 'allow',
  priority: 60,
  resource_type: 'document',
  actionsText: 'read',
  condition_logic: 'AND',
  enabled: true,
  conditions: [
    { field: 'subject.region', operator: 'eq', mode: 'value_ref', rawValue: '', valueRef: 'resource.region' },
  ],
};

function parseLiteral(raw: string): unknown {
  const s = raw.trim();
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s !== '' && !Number.isNaN(Number(s))) return Number(s);
  if (s.startsWith('[') && s.endsWith(']')) {
    try {
      return JSON.parse(s);
    } catch {
      return s
        .slice(1, -1)
        .split(',')
        .map((x) => x.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
    }
  }
  if (s.includes(',')) {
    return s.split(',').map((x) => x.trim()).filter(Boolean);
  }
  return s;
}

function formatLiteral(val: unknown): string {
  if (Array.isArray(val)) return JSON.stringify(val);
  if (val === undefined || val === null) return '';
  return String(val);
}

function renderConditionExpr(c: PolicyCondition): string {
  const rhs = c.value_ref ? c.value_ref : JSON.stringify(c.value);
  return `${c.field} ${c.operator} ${rhs}`;
}

export function PoliciesPage() {
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PolicyItem | null>(null);
  const [form, setForm] = useState<PolicyFormState>(emptyForm);
  const [formError, setFormError] = useState('');

  const { data: policies = [], isLoading, error } = useQuery({
    queryKey: ['policies'],
    queryFn: fetchPoliciesApi,
  });

  const createMutation = useMutation({ mutationFn: createPolicyApi });
  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: number; body: PolicyPayload }) => updatePolicyApi(id, body),
  });
  const deleteMutation = useMutation({
    mutationFn: deletePolicyApi,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['policies'] }),
  });

  const openCreate = () => {
    setEditing(null);
    setForm(structuredClone(emptyForm));
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (p: PolicyItem) => {
    setEditing(p);
    setForm({
      code: p.code,
      name: p.name,
      description: p.description,
      effect: p.effect,
      priority: p.priority,
      resource_type: p.resource_type,
      actionsText: p.actions.join(', '),
      condition_logic: p.condition_logic,
      enabled: p.enabled,
      conditions: (p.conditions || []).map((c) => ({
        field: c.field,
        operator: c.operator,
        mode: c.value_ref ? 'value_ref' : 'value',
        rawValue: formatLiteral(c.value),
        valueRef: c.value_ref || '',
      })),
    });
    setFormError('');
    setModalOpen(true);
  };

  const handleToggleEnabled = async (p: PolicyItem) => {
    try {
      await updateMutation.mutateAsync({
        id: p.id,
        body: {
          name: p.name,
          description: p.description,
          effect: p.effect,
          priority: p.priority,
          resource_type: p.resource_type,
          actions: p.actions,
          condition_logic: p.condition_logic,
          conditions: p.conditions,
          enabled: !p.enabled,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ['policies'] });
      await queryClient.invalidateQueries({ queryKey: ['documents'] });
    } catch (err) {
      window.alert(err instanceof Error ? err.message : '切换失败');
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    const actions = form.actionsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (actions.length === 0) {
      setFormError('至少需要填写一个 action（如 read、approve 或 *）');
      return;
    }

    const conditions: PolicyCondition[] = form.conditions
      .filter((c) => c.field.trim() !== '')
      .map((c) =>
        c.mode === 'value_ref'
          ? { field: c.field.trim(), operator: c.operator, value_ref: c.valueRef.trim() }
          : { field: c.field.trim(), operator: c.operator, value: parseLiteral(c.rawValue) },
      );

    const payload: PolicyPayload = {
      code: editing ? undefined : form.code.trim(),
      name: form.name.trim(),
      description: form.description.trim(),
      effect: form.effect,
      priority: Number(form.priority),
      resource_type: form.resource_type.trim(),
      actions,
      condition_logic: form.condition_logic,
      conditions,
      enabled: form.enabled,
    };

    try {
      if (editing) {
        await updateMutation.mutateAsync({ id: editing.id, body: payload });
      } else {
        await createMutation.mutateAsync(payload);
      }
      await queryClient.invalidateQueries({ queryKey: ['policies'] });
      await queryClient.invalidateQueries({ queryKey: ['documents'] });
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '保存策略失败');
    }
  };

  const addConditionRow = () => {
    setForm((prev) => ({
      ...prev,
      conditions: [
        ...prev.conditions,
        { field: 'subject.department', operator: 'eq', mode: 'value', rawValue: 'finance', valueRef: '' },
      ],
    }));
  };

  const updateConditionRow = (idx: number, patch: Partial<ConditionDraft>) => {
    setForm((prev) => ({
      ...prev,
      conditions: prev.conditions.map((c, i) => (i === idx ? { ...c, ...patch } : c)),
    }));
  };

  const removeConditionRow = (idx: number) => {
    setForm((prev) => ({
      ...prev,
      conditions: prev.conditions.filter((_, i) => i !== idx),
    }));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>ABAC 策略中心（PAP）</h1>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
            组合算法：<strong>deny-overrides</strong>（显式拒绝优先，其次按优先级匹配 Allow，默认拒绝）。支持静态阈值与跨属性动态比较（<code>value_ref</code>）。
          </div>
        </div>

        <Can cap="policy:manage">
          <button
            type="button"
            onClick={openCreate}
            style={{
              padding: '8px 14px',
              borderRadius: 6,
              border: 'none',
              background: '#0f172a',
              color: '#ffffff',
              fontSize: 13,
              cursor: 'pointer',
            }}
          >
            + 新增 ABAC 策略
          </button>
        </Can>
      </div>

      {error && (
        <div style={{ color: '#dc2626', fontSize: 14 }}>
          {error instanceof Error ? error.message : '加载策略失败'}
        </div>
      )}

      {isLoading ? (
        <div style={{ color: '#64748b', fontSize: 14 }}>加载中...</div>
      ) : (
        <div style={{ background: '#ffffff', borderRadius: 10, border: '1px solid #e2e8f0', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: '#f8fafc', textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                <th style={{ padding: '10px 12px' }}>优先级 / 效果</th>
                <th style={{ padding: '10px 12px' }}>策略名称与编码</th>
                <th style={{ padding: '10px 12px' }}>目标资源与动作</th>
                <th style={{ padding: '10px 12px' }}>属性判定条件</th>
                <th style={{ padding: '10px 12px' }}>状态</th>
                <th style={{ padding: '10px 12px' }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {policies.map((p) => (
                <tr key={p.id} style={{ borderBottom: '1px solid #f1f5f9', opacity: p.enabled ? 1 : 0.55 }}>
                  <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                    <span
                      style={{
                        padding: '2px 7px',
                        borderRadius: 4,
                        fontSize: 11,
                        fontWeight: 700,
                        background: p.effect === 'deny' ? '#fee2e2' : '#dcfce7',
                        color: p.effect === 'deny' ? '#991b1b' : '#166534',
                        marginRight: 6,
                      }}
                    >
                      {p.effect.toUpperCase()}
                    </span>
                    <span style={{ fontSize: 12, color: '#475569' }}>P{p.priority}</span>
                  </td>

                  <td style={{ padding: '10px 12px', maxWidth: 260 }}>
                    <div style={{ fontWeight: 600 }}>{p.name}</div>
                    <code style={{ fontSize: 11, color: '#64748b' }}>{p.code}</code>
                    {p.description && (
                      <div style={{ fontSize: 11, color: '#64748b', marginTop: 3 }}>{p.description}</div>
                    )}
                  </td>

                  <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                    <code>{p.resource_type}</code>
                    <div style={{ fontSize: 11, color: '#475569', marginTop: 3 }}>
                      [{p.actions.join(', ')}]
                    </div>
                  </td>

                  <td style={{ padding: '10px 12px' }}>
                    {p.conditions.length === 0 ? (
                      <span style={{ fontSize: 12, color: '#64748b' }}>无附加条件（匹配目标即生效）</span>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                        <span style={{ fontSize: 10, fontWeight: 700, color: '#64748b' }}>{p.condition_logic}</span>
                        {p.conditions.map((c, idx) => (
                          <code
                            key={`${c.field}-${idx}`}
                            style={{
                              fontSize: 11,
                              background: '#f8fafc',
                              padding: '2px 6px',
                              borderRadius: 4,
                              border: '1px solid #e2e8f0',
                              width: 'fit-content',
                            }}
                          >
                            {renderConditionExpr(c)}
                          </code>
                        ))}
                      </div>
                    )}
                  </td>

                  <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                    <Can
                      cap="policy:manage"
                      fallback={<span>{p.enabled ? '启用' : '停用'}</span>}
                    >
                      <button
                        type="button"
                        onClick={() => void handleToggleEnabled(p)}
                        style={{
                          padding: '3px 8px',
                          borderRadius: 999,
                          fontSize: 11,
                          border: '1px solid #cbd5e1',
                          background: p.enabled ? '#f0fdf4' : '#f1f5f9',
                          color: p.enabled ? '#166534' : '#64748b',
                          cursor: 'pointer',
                        }}
                      >
                        {p.enabled ? '已启用' : '已停用'}
                      </button>
                    </Can>
                  </td>

                  <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                    <Can cap="policy:manage" fallback={<span style={{ fontSize: 12, color: '#94a3b8' }}>只读</span>}>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          onClick={() => openEdit(p)}
                          style={{
                            padding: '4px 10px',
                            borderRadius: 4,
                            border: '1px solid #cbd5e1',
                            background: '#fff',
                            cursor: 'pointer',
                            fontSize: 12,
                          }}
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!window.confirm(`确认删除策略「${p.name}」吗？`)) return;
                            void deleteMutation.mutateAsync(p.id);
                          }}
                          style={{
                            padding: '4px 10px',
                            borderRadius: 4,
                            border: '1px solid #fecaca',
                            background: '#fef2f2',
                            color: '#dc2626',
                            cursor: 'pointer',
                            fontSize: 12,
                          }}
                        >
                          删除
                        </button>
                      </div>
                    </Can>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'grid',
            placeItems: 'center',
            zIndex: 50,
            padding: 16,
            overflowY: 'auto',
          }}
        >
          <form
            onSubmit={handleSave}
            style={{
              width: '100%',
              maxWidth: 680,
              background: '#ffffff',
              borderRadius: 10,
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <h2 style={{ margin: 0, fontSize: 18 }}>{editing ? '编辑 ABAC 策略' : '新增 ABAC 策略'}</h2>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                策略编码（唯一标识）
                <input
                  value={form.code}
                  disabled={Boolean(editing)}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  placeholder="如 allow-east-sales-export"
                  required
                  style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                策略名称
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  required
                  style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                效果（Effect）
                <select
                  value={form.effect}
                  onChange={(e) => setForm({ ...form, effect: e.target.value as 'allow' | 'deny' })}
                  style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                >
                  <option value="allow">allow（允许）</option>
                  <option value="deny">deny（显式拒绝，覆盖所有 allow）</option>
                </select>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                优先级（越大越优先）
                <input
                  type="number"
                  value={form.priority}
                  onChange={(e) => setForm({ ...form, priority: Number(e.target.value) })}
                  style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                资源类型（resource_type）
                <select
                  value={form.resource_type}
                  onChange={(e) => setForm({ ...form, resource_type: e.target.value })}
                  style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                >
                  <option value="document">document（业务单据）</option>
                  <option value="policy">policy（策略中心）</option>
                  <option value="user">user（用户主体）</option>
                  <option value="simulator">simulator（模拟沙箱）</option>
                  <option value="*">*（全部资源）</option>
                </select>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                动作列表（逗号分隔，如 read, approve 或 *）
                <input
                  value={form.actionsText}
                  onChange={(e) => setForm({ ...form, actionsText: e.target.value })}
                  required
                  style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                />
              </label>
            </div>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              策略说明
              <input
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
              />
            </label>

            {/* 结构化条件构建器 */}
            <div style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 12, background: '#f8fafc' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                  <strong>属性判定条件</strong>
                  <select
                    value={form.condition_logic}
                    onChange={(e) => setForm({ ...form, condition_logic: e.target.value as 'AND' | 'OR' })}
                    style={{ padding: '3px 6px', borderRadius: 4, border: '1px solid #cbd5e1', fontSize: 12 }}
                  >
                    <option value="AND">AND（全部满足）</option>
                    <option value="OR">OR（任一满足）</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={addConditionRow}
                  style={{
                    padding: '4px 10px',
                    fontSize: 12,
                    borderRadius: 4,
                    border: '1px solid #cbd5e1',
                    background: '#fff',
                    cursor: 'pointer',
                  }}
                >
                  + 添加条件
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {form.conditions.map((c, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1.3fr 0.8fr 0.9fr 1.3fr auto',
                      gap: 6,
                      alignItems: 'center',
                    }}
                  >
                    <input
                      value={c.field}
                      onChange={(e) => updateConditionRow(idx, { field: e.target.value })}
                      placeholder="subject.region / env.hour"
                      style={{ padding: '6px 8px', borderRadius: 4, border: '1px solid #cbd5e1', fontSize: 12 }}
                    />
                    <select
                      value={c.operator}
                      onChange={(e) =>
                        updateConditionRow(idx, { operator: e.target.value as PolicyCondition['operator'] })
                      }
                      style={{ padding: '6px 6px', borderRadius: 4, border: '1px solid #cbd5e1', fontSize: 12 }}
                    >
                      <option value="eq">eq (=)</option>
                      <option value="neq">neq (!=)</option>
                      <option value="gt">gt (&gt;)</option>
                      <option value="gte">gte (&gt;=)</option>
                      <option value="lt">lt (&lt;)</option>
                      <option value="lte">lte (&lt;=)</option>
                      <option value="in">in</option>
                      <option value="not_in">not_in</option>
                      <option value="contains">contains</option>
                    </select>
                    <select
                      value={c.mode}
                      onChange={(e) =>
                        updateConditionRow(idx, { mode: e.target.value as 'value' | 'value_ref' })
                      }
                      style={{ padding: '6px 6px', borderRadius: 4, border: '1px solid #cbd5e1', fontSize: 12 }}
                    >
                      <option value="value">静态值</option>
                      <option value="value_ref">引用属性</option>
                    </select>
                    {c.mode === 'value_ref' ? (
                      <input
                        value={c.valueRef}
                        onChange={(e) => updateConditionRow(idx, { valueRef: e.target.value })}
                        placeholder="resource.region / subject.id"
                        style={{ padding: '6px 8px', borderRadius: 4, border: '1px solid #cbd5e1', fontSize: 12 }}
                      />
                    ) : (
                      <input
                        value={c.rawValue}
                        onChange={(e) => updateConditionRow(idx, { rawValue: e.target.value })}
                        placeholder='10000 或 ["confidential","secret"]'
                        style={{ padding: '6px 8px', borderRadius: 4, border: '1px solid #cbd5e1', fontSize: 12 }}
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => removeConditionRow(idx)}
                      style={{
                        padding: '5px 8px',
                        borderRadius: 4,
                        border: '1px solid #fecaca',
                        background: '#fef2f2',
                        color: '#dc2626',
                        fontSize: 12,
                        cursor: 'pointer',
                      }}
                    >
                      删
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {formError && <div style={{ color: '#dc2626', fontSize: 13 }}>{formError}</div>}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}
              >
                取消
              </button>
              <button
                type="submit"
                disabled={createMutation.isPending || updateMutation.isPending}
                style={{ padding: '8px 14px', borderRadius: 6, border: 'none', background: '#0f172a', color: '#fff', cursor: 'pointer' }}
              >
                保存策略
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
