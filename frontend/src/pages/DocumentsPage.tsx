import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  approveDocumentApi,
  createDocumentApi,
  deleteDocumentApi,
  exportDocumentApi,
  fetchDocumentsApi,
  updateDocumentApi,
  type Decision,
  type DocumentPayload,
  type DocumentWithAccess,
} from '../api/abac';
import { ApiError } from '../api/client';
import { Can } from '../components/Can';
import { DecisionTraceBox } from '../components/DecisionTraceBox';
import { useAuthStore } from '../stores/auth';

const emptyDocForm: DocumentPayload = {
  title: '',
  doc_type: 'expense',
  department: 'finance',
  region: 'east',
  classification: 'internal',
  amount: 5000,
  status: 'draft',
  content: '',
};

const CLASS_STYLE: Record<string, { bg: string; color: string }> = {
  public: { bg: '#f1f5f9', color: '#334155' },
  internal: { bg: '#dbeafe', color: '#1e40af' },
  confidential: { bg: '#fef3c7', color: '#92400e' },
  secret: { bg: '#fee2e2', color: '#991b1b' },
};

export function DocumentsPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);

  const [includeDenied, setIncludeDenied] = useState(true);
  const [traceState, setTraceState] = useState<{ title: string; decision: Decision } | null>(null);
  const [toast, setToast] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<DocumentWithAccess | null>(null);
  const [form, setForm] = useState<DocumentPayload>(emptyDocForm);
  const [formError, setFormError] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['documents', includeDenied],
    queryFn: () => fetchDocumentsApi(includeDenied),
  });

  const docs = data?.items || [];

  const createMutation = useMutation({ mutationFn: createDocumentApi });
  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: number; body: DocumentPayload }) => updateDocumentApi(id, body),
  });
  const approveMutation = useMutation({ mutationFn: approveDocumentApi });
  const exportMutation = useMutation({ mutationFn: exportDocumentApi });
  const deleteMutation = useMutation({ mutationFn: deleteDocumentApi });

  const openCreate = () => {
    setEditingDoc(null);
    setForm({
      ...emptyDocForm,
      department: user?.department || 'finance',
      region: user?.region === 'all' ? 'east' : user?.region || 'east',
    });
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (doc: DocumentWithAccess) => {
    setEditingDoc(doc);
    setForm({
      title: doc.title,
      doc_type: doc.doc_type,
      department: doc.department,
      region: doc.region,
      classification: doc.classification,
      amount: doc.amount,
      status: doc.status,
      content: doc.content,
    });
    setFormError('');
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    try {
      if (editingDoc) {
        const res = await updateMutation.mutateAsync({ id: editingDoc.id, body: form });
        setTraceState({ title: `编辑单据 #${editingDoc.id} · PEP 裁决`, decision: res.decision });
        setToast(`已更新单据「${res.document.title}」`);
      } else {
        const res = await createMutation.mutateAsync(form);
        setTraceState({ title: `新建单据 #${res.document.id} · PEP 裁决`, decision: res.decision });
        setToast(`已新建单据「${res.document.title}」`);
      }
      await queryClient.invalidateQueries({ queryKey: ['documents'] });
      setModalOpen(false);
    } catch (err) {
      if (err instanceof ApiError && err.decision) {
        setTraceState({ title: '保存被 PEP 拒绝', decision: err.decision });
      }
      setFormError(err instanceof Error ? err.message : '保存失败');
    }
  };

  const runAction = async (
    doc: DocumentWithAccess,
    actionLabel: string,
    fn: () => Promise<{ decision: Decision }>,
    successMsg: string,
  ) => {
    setToast('');
    try {
      const res = await fn();
      setTraceState({ title: `${actionLabel}「${doc.title}」· PEP 放行`, decision: res.decision });
      setToast(successMsg);
      await queryClient.invalidateQueries({ queryKey: ['documents'] });
    } catch (err) {
      if (err instanceof ApiError && err.decision) {
        setTraceState({ title: `${actionLabel}「${doc.title}」· PEP 拦截 (403)`, decision: err.decision });
      } else {
        setToast(err instanceof Error ? err.message : `${actionLabel}失败`);
      }
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>受控业务单据（ABAC 资源级 PEP 演示）</h1>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
            每行按 <code>subject × resource × env</code> 实时评估读/改/审/导出/删权限。即使强行点击受限操作，后端 PEP 也会返回 403 与完整决策追踪。
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={includeDenied}
              onChange={(e) => setIncludeDenied(e.target.checked)}
            />
            显示无权单据（查看行级过滤原因）
          </label>

          <Can
            cap="document:create"
            fallback={
              <span style={{ fontSize: 12, color: '#94a3b8' }}>当前职级不可新建单据</span>
            }
          >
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
              + 新建单据
            </button>
          </Can>
        </div>
      </div>

      {toast && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 8,
            background: '#f0fdf4',
            border: '1px solid #86efac',
            color: '#166534',
            fontSize: 13,
          }}
        >
          {toast}
        </div>
      )}

      {traceState && (
        <DecisionTraceBox
          title={traceState.title}
          decision={traceState.decision}
          onClose={() => setTraceState(null)}
        />
      )}

      {error && (
        <div style={{ color: '#dc2626', fontSize: 14 }}>
          {error instanceof Error ? error.message : '加载单据失败'}
        </div>
      )}

      {isLoading ? (
        <div style={{ color: '#64748b', fontSize: 14 }}>加载中...</div>
      ) : (
        <div style={{ background: '#ffffff', borderRadius: 10, border: '1px solid #e2e8f0', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: '#f8fafc', textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                <th style={{ padding: '10px 12px' }}>单据与资源属性</th>
                <th style={{ padding: '10px 12px' }}>金额</th>
                <th style={{ padding: '10px 12px' }}>密级 / 状态</th>
                <th style={{ padding: '10px 12px' }}>创建者</th>
                <th style={{ padding: '10px 12px' }}>当前允许动作</th>
                <th style={{ padding: '10px 12px' }}>PEP 实时操作（可点受限项触发 403 溯源）</th>
              </tr>
            </thead>
            <tbody>
              {docs.map((doc) => {
                const cls = CLASS_STYLE[doc.classification] || CLASS_STYLE.internal;
                const canApprove = doc.allowed_actions.includes('approve');
                const canExport = doc.allowed_actions.includes('export');
                const canUpdate = doc.allowed_actions.includes('update');
                const canDelete = doc.allowed_actions.includes('delete');

                return (
                  <tr
                    key={doc.id}
                    style={{
                      borderBottom: '1px solid #f1f5f9',
                      background: doc.readable ? '#ffffff' : '#fafafa',
                      opacity: doc.readable ? 1 : 0.78,
                    }}
                  >
                    <td style={{ padding: '10px 12px', maxWidth: 320 }}>
                      <div style={{ fontWeight: 600, color: '#0f172a' }}>
                        {!doc.readable && <span style={{ color: '#dc2626', marginRight: 4 }}>[行级受限]</span>}
                        {doc.title}
                      </div>
                      <div style={{ fontSize: 11, color: '#64748b', marginTop: 3 }}>
                        type=<code>{doc.doc_type}</code> · region=<code>{doc.region}</code> · dept=
                        <code>{doc.department}</code>
                      </div>
                      <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>{doc.content}</div>
                    </td>

                    <td style={{ padding: '10px 12px', fontWeight: 600, whiteSpace: 'nowrap' }}>
                      {doc.amount > 0 ? `¥${doc.amount.toLocaleString()}` : '-'}
                    </td>

                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                      <span
                        style={{
                          padding: '2px 8px',
                          borderRadius: 4,
                          fontSize: 11,
                          fontWeight: 600,
                          background: cls.bg,
                          color: cls.color,
                          marginRight: 6,
                        }}
                      >
                        {doc.classification}
                      </span>
                      <span style={{ fontSize: 12, color: '#475569' }}>{doc.status}</span>
                    </td>

                    <td style={{ padding: '10px 12px', fontSize: 12, color: '#475569' }}>{doc.owner_name}</td>

                    <td style={{ padding: '10px 12px' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {doc.allowed_actions.length > 0 ? (
                          doc.allowed_actions.map((act) => (
                            <span
                              key={act}
                              style={{
                                fontSize: 11,
                                padding: '1px 6px',
                                borderRadius: 4,
                                background: '#dcfce7',
                                color: '#166534',
                                fontWeight: 600,
                              }}
                            >
                              {act}
                            </span>
                          ))
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setTraceState({
                                title: `读取「${doc.title}」被行级过滤`,
                                decision: doc.action_decisions.read,
                              })
                            }
                            style={{
                              fontSize: 11,
                              padding: '2px 8px',
                              borderRadius: 4,
                              border: '1px solid #fecaca',
                              background: '#fef2f2',
                              color: '#991b1b',
                              cursor: 'pointer',
                            }}
                          >
                            无权 · 查看原因
                          </button>
                        )}
                      </div>
                    </td>

                    <td style={{ padding: '10px 12px' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(
                              doc,
                              '审批',
                              () => approveDocumentApi(doc.id),
                              `审批通过：「${doc.title}」`,
                            )
                          }
                          disabled={approveMutation.isPending}
                          style={{
                            padding: '4px 9px',
                            borderRadius: 4,
                            fontSize: 12,
                            cursor: 'pointer',
                            border: `1px solid ${canApprove ? '#16a34a' : '#e2e8f0'}`,
                            background: canApprove ? '#f0fdf4' : '#f8fafc',
                            color: canApprove ? '#166534' : '#94a3b8',
                          }}
                          title={doc.action_decisions.approve?.reason}
                        >
                          {canApprove ? '审批' : '审批(试探403)'}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            void runAction(
                              doc,
                              '导出',
                              () => exportDocumentApi(doc.id),
                              `导出成功：「${doc.title}」`,
                            )
                          }
                          disabled={exportMutation.isPending}
                          style={{
                            padding: '4px 9px',
                            borderRadius: 4,
                            fontSize: 12,
                            cursor: 'pointer',
                            border: `1px solid ${canExport ? '#2563eb' : '#e2e8f0'}`,
                            background: canExport ? '#eff6ff' : '#f8fafc',
                            color: canExport ? '#1d4ed8' : '#94a3b8',
                          }}
                          title={doc.action_decisions.export?.reason}
                        >
                          {canExport ? '导出' : '导出(试探403)'}
                        </button>

                        <Can actions={doc.allowed_actions} action="update">
                          <button
                            type="button"
                            onClick={() => openEdit(doc)}
                            style={{
                              padding: '4px 9px',
                              borderRadius: 4,
                              fontSize: 12,
                              border: '1px solid #cbd5e1',
                              background: '#ffffff',
                              cursor: 'pointer',
                            }}
                          >
                            编辑
                          </button>
                        </Can>

                        <Can actions={doc.allowed_actions} action="delete">
                          <button
                            type="button"
                            onClick={() => {
                              if (!window.confirm(`确认删除单据「${doc.title}」？`)) return;
                              void runAction(
                                doc,
                                '删除',
                                () => deleteDocumentApi(doc.id),
                                `已删除单据：「${doc.title}」`,
                              );
                            }}
                            disabled={deleteMutation.isPending}
                            style={{
                              padding: '4px 9px',
                              borderRadius: 4,
                              fontSize: 12,
                              border: '1px solid #fecaca',
                              background: '#fef2f2',
                              color: '#dc2626',
                              cursor: 'pointer',
                            }}
                          >
                            删除
                          </button>
                        </Can>

                        {!canUpdate && !canDelete && (
                          <button
                            type="button"
                            onClick={() =>
                              setTraceState({
                                title: `编辑「${doc.title}」判定详情`,
                                decision: doc.action_decisions.update,
                              })
                            }
                            style={{
                              padding: '4px 8px',
                              borderRadius: 4,
                              fontSize: 11,
                              border: '1px solid #e2e8f0',
                              background: '#ffffff',
                              color: '#64748b',
                              cursor: 'pointer',
                            }}
                          >
                            溯源
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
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
          }}
        >
          <form
            onSubmit={handleSave}
            style={{
              width: 480,
              background: '#ffffff',
              borderRadius: 10,
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <h2 style={{ margin: 0, fontSize: 18 }}>{editingDoc ? '编辑单据' : '新建业务单据'}</h2>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              标题
              <input
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                required
                style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
              />
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                单据类型
                <select
                  value={form.doc_type}
                  onChange={(e) => setForm({ ...form, doc_type: e.target.value })}
                  style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                >
                  <option value="expense">expense（报销/采购单）</option>
                  <option value="contract">contract（合同）</option>
                  <option value="report">report（技术/制度文档）</option>
                </select>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                金额（元）
                <input
                  type="number"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })}
                  style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                所属部门
                <select
                  value={form.department}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                  style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                >
                  <option value="finance">finance（财务）</option>
                  <option value="sales">sales（销售）</option>
                  <option value="engineering">engineering（研发）</option>
                  <option value="general">general（综合）</option>
                </select>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                所属大区
                <select
                  value={form.region}
                  onChange={(e) => setForm({ ...form, region: e.target.value })}
                  style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                >
                  <option value="east">east（华东）</option>
                  <option value="south">south（华南）</option>
                  <option value="north">north（华北）</option>
                  <option value="all">all（全大区）</option>
                </select>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                数据密级
                <select
                  value={form.classification}
                  onChange={(e) => setForm({ ...form, classification: e.target.value })}
                  style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                >
                  <option value="public">public（公开）</option>
                  <option value="internal">internal（内部）</option>
                  <option value="confidential">confidential（机密）</option>
                  <option value="secret">secret（绝密）</option>
                </select>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                状态
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                  style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                >
                  <option value="draft">draft（草稿）</option>
                  <option value="pending">pending（待审批）</option>
                  <option value="approved">approved（已批准）</option>
                </select>
              </label>
            </div>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              摘要说明
              <textarea
                rows={3}
                value={form.content}
                onChange={(e) => setForm({ ...form, content: e.target.value })}
                style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontFamily: 'inherit' }}
              />
            </label>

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
                保存
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
