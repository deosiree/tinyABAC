import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  createUserApi,
  deleteUserApi,
  fetchUsersApi,
  updateUserApi,
  type UserProfile,
} from '../api/abac';
import { Can } from '../components/Can';
import { useAuthStore } from '../stores/auth';

interface UserFormState {
  username: string;
  password: string;
  nickname: string;
  email: string;
  status: number;
  department: string;
  region: string;
  level: number;
  clearance: string;
  is_admin: boolean;
  mfa_enabled: boolean;
  attributesJson: string;
}

const emptyForm: UserFormState = {
  username: '',
  password: '',
  nickname: '',
  email: '',
  status: 1,
  department: 'finance',
  region: 'east',
  level: 1,
  clearance: 'internal',
  is_admin: false,
  mfa_enabled: false,
  attributesJson: '{}',
};

export function UsersPage() {
  const queryClient = useQueryClient();
  const currentUser = useAuthStore((s) => s.user);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [form, setForm] = useState<UserFormState>(emptyForm);
  const [formError, setFormError] = useState('');

  const { data: users = [], isLoading, error } = useQuery({
    queryKey: ['users'],
    queryFn: fetchUsersApi,
  });

  const createMutation = useMutation({ mutationFn: createUserApi });
  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: number; body: Parameters<typeof updateUserApi>[1] }) =>
      updateUserApi(id, body),
  });
  const deleteMutation = useMutation({
    mutationFn: deleteUserApi,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['users'] }),
  });

  const openCreate = () => {
    setEditingUser(null);
    setForm(emptyForm);
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (u: UserProfile) => {
    setEditingUser(u);
    setForm({
      username: u.username,
      password: '',
      nickname: u.nickname,
      email: u.email,
      status: u.status,
      department: u.department,
      region: u.region,
      level: u.level,
      clearance: u.clearance,
      is_admin: u.is_admin,
      mfa_enabled: u.mfa_enabled,
      attributesJson: JSON.stringify(u.attributes || {}, null, 2),
    });
    setFormError('');
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');

    let parsedAttrs: Record<string, unknown> = {};
    try {
      parsedAttrs = form.attributesJson.trim() ? JSON.parse(form.attributesJson) : {};
    } catch {
      setFormError('扩展属性必须是合法 JSON 对象');
      return;
    }

    try {
      if (editingUser) {
        await updateMutation.mutateAsync({
          id: editingUser.id,
          body: {
            nickname: form.nickname,
            email: form.email,
            password: form.password || undefined,
            status: form.status,
            department: form.department,
            region: form.region,
            level: Number(form.level),
            clearance: form.clearance,
            is_admin: form.is_admin,
            mfa_enabled: form.mfa_enabled,
            attributes: parsedAttrs,
          },
        });
      } else {
        await createMutation.mutateAsync({
          username: form.username,
          password: form.password,
          nickname: form.nickname,
          email: form.email,
          status: form.status,
          department: form.department,
          region: form.region,
          level: Number(form.level),
          clearance: form.clearance,
          is_admin: form.is_admin,
          mfa_enabled: form.mfa_enabled,
          attributes: parsedAttrs,
        });
      }
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '保存失败');
    }
  };

  const handleDelete = async (u: UserProfile) => {
    if (!window.confirm(`确认删除主体用户「${u.username}」吗？`)) return;
    try {
      await deleteMutation.mutateAsync(u.id);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : '删除失败');
    }
  };

  const saving = createMutation.isPending || updateMutation.isPending;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>主体与属性管理（Subject PIP）</h1>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
            修改用户的部门、大区、职级或密级后立即生效（PIP 每次请求实时加载最新属性，无需重新分配角色）。
          </div>
        </div>
        <Can cap="user:manage">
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
            + 新增主体用户
          </button>
        </Can>
      </div>

      {error && (
        <div style={{ color: '#dc2626', fontSize: 14 }}>
          {error instanceof Error ? error.message : '加载用户失败'}
        </div>
      )}

      {isLoading ? (
        <div style={{ color: '#64748b', fontSize: 14 }}>加载中...</div>
      ) : (
        <div style={{ background: '#ffffff', borderRadius: 10, border: '1px solid #e2e8f0', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: '#f8fafc', textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                <th style={{ padding: '10px 12px' }}>ID</th>
                <th style={{ padding: '10px 12px' }}>账号 / 昵称</th>
                <th style={{ padding: '10px 12px' }}>部门</th>
                <th style={{ padding: '10px 12px' }}>大区</th>
                <th style={{ padding: '10px 12px' }}>职级</th>
                <th style={{ padding: '10px 12px' }}>密级</th>
                <th style={{ padding: '10px 12px' }}>安全属性</th>
                <th style={{ padding: '10px 12px' }}>扩展属性</th>
                <th style={{ padding: '10px 12px' }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '10px 12px' }}>{u.id}</td>
                  <td style={{ padding: '10px 12px' }}>
                    <div style={{ fontWeight: 600 }}>{u.username}</div>
                    <div style={{ fontSize: 12, color: '#64748b' }}>{u.nickname}</div>
                  </td>
                  <td style={{ padding: '10px 12px' }}><code>{u.department}</code></td>
                  <td style={{ padding: '10px 12px' }}><code>{u.region}</code></td>
                  <td style={{ padding: '10px 12px' }}>L{u.level}</td>
                  <td style={{ padding: '10px 12px' }}><code>{u.clearance}</code></td>
                  <td style={{ padding: '10px 12px', fontSize: 12 }}>
                    {u.is_admin && (
                      <span style={{ padding: '1px 6px', borderRadius: 4, background: '#fee2e2', color: '#991b1b', marginRight: 4, fontWeight: 600 }}>
                        Admin
                      </span>
                    )}
                    <span style={{ padding: '1px 6px', borderRadius: 4, background: u.mfa_enabled ? '#dcfce7' : '#f1f5f9', color: u.mfa_enabled ? '#166534' : '#64748b' }}>
                      {u.mfa_enabled ? 'MFA' : '无MFA'}
                    </span>
                  </td>
                  <td style={{ padding: '10px 12px', fontSize: 11, color: '#64748b', maxWidth: 200 }}>
                    <code>{JSON.stringify(u.attributes || {})}</code>
                  </td>
                  <td style={{ padding: '10px 12px', display: 'flex', gap: 6 }}>
                    <Can cap="user:manage">
                      <button
                        type="button"
                        onClick={() => openEdit(u)}
                        style={{ padding: '4px 10px', borderRadius: 4, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontSize: 12 }}
                      >
                        编辑属性
                      </button>
                      <button
                        type="button"
                        disabled={currentUser?.id === u.id || deleteMutation.isPending}
                        onClick={() => void handleDelete(u)}
                        style={{
                          padding: '4px 10px',
                          borderRadius: 4,
                          border: '1px solid #fecaca',
                          background: '#fef2f2',
                          color: '#dc2626',
                          cursor: currentUser?.id === u.id ? 'not-allowed' : 'pointer',
                          opacity: currentUser?.id === u.id ? 0.5 : 1,
                          fontSize: 12,
                        }}
                      >
                        删除
                      </button>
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
          }}
        >
          <form
            onSubmit={handleSubmit}
            style={{
              width: 500,
              background: '#ffffff',
              borderRadius: 10,
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <h2 style={{ margin: 0, fontSize: 18 }}>{editingUser ? '编辑主体属性' : '新增主体用户'}</h2>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                用户名
                <input
                  value={form.username}
                  disabled={Boolean(editingUser)}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                  required
                  style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                {editingUser ? '新密码（留空不改）' : '密码（>=6位）'}
                <input
                  type="password"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  required={!editingUser}
                  minLength={6}
                  style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                昵称
                <input
                  value={form.nickname}
                  onChange={(e) => setForm({ ...form, nickname: e.target.value })}
                  style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                邮箱
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                部门 (department)
                <select
                  value={form.department}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                  style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                >
                  <option value="finance">finance（财务）</option>
                  <option value="sales">sales（销售）</option>
                  <option value="engineering">engineering（研发）</option>
                  <option value="security">security（安全）</option>
                  <option value="general">general（综合）</option>
                </select>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                大区 (region)
                <select
                  value={form.region}
                  onChange={(e) => setForm({ ...form, region: e.target.value })}
                  style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                >
                  <option value="east">east（华东）</option>
                  <option value="south">south（华南）</option>
                  <option value="north">north（华北）</option>
                  <option value="all">all（全大区）</option>
                </select>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                职级 (level: 0-5)
                <input
                  type="number"
                  min={0}
                  max={5}
                  value={form.level}
                  onChange={(e) => setForm({ ...form, level: Number(e.target.value) })}
                  style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                密级 (clearance)
                <select
                  value={form.clearance}
                  onChange={(e) => setForm({ ...form, clearance: e.target.value })}
                  style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                >
                  <option value="public">public</option>
                  <option value="internal">internal</option>
                  <option value="confidential">confidential</option>
                  <option value="secret">secret</option>
                </select>
              </label>
            </div>

            <div style={{ display: 'flex', gap: 16, fontSize: 13 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="checkbox"
                  checked={form.is_admin}
                  onChange={(e) => setForm({ ...form, is_admin: e.target.checked })}
                />
                安全管理员 (is_admin)
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="checkbox"
                  checked={form.mfa_enabled}
                  onChange={(e) => setForm({ ...form, mfa_enabled: e.target.checked })}
                />
                启用 MFA (mfa_enabled)
              </label>
            </div>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              扩展属性 JSON（如 {`{"cost_center":"EAST-FIN"}`}）
              <textarea
                rows={3}
                value={form.attributesJson}
                onChange={(e) => setForm({ ...form, attributesJson: e.target.value })}
                style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontFamily: 'ui-monospace, monospace', fontSize: 12 }}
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
                disabled={saving}
                style={{ padding: '8px 14px', borderRadius: 6, border: 'none', background: '#0f172a', color: '#fff', cursor: 'pointer' }}
              >
                {saving ? '保存中...' : '保存'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
