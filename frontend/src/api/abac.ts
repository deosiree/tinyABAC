import { request } from './client';

export interface UserProfile {
  id: number;
  tenant_id: number;
  username: string;
  nickname: string;
  email: string;
  status: number;
  department: string;
  region: string;
  level: number;
  clearance: string;
  is_admin: boolean;
  mfa_enabled: boolean;
  attributes: Record<string, unknown>;
}

export interface EnvContext {
  hour: number;
  weekday: number;
  is_workday: boolean;
  ip: string;
  network: 'intranet' | 'external';
  mfa_verified: boolean;
  time: string;
}

export interface PolicyCondition {
  field: string;
  operator: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'not_in' | 'contains';
  value?: unknown;
  value_ref?: string;
}

export interface PolicyItem {
  id: number;
  tenant_id: number;
  code: string;
  name: string;
  description: string;
  effect: 'allow' | 'deny';
  priority: number;
  resource_type: string;
  actions: string[];
  condition_logic: 'AND' | 'OR';
  conditions: PolicyCondition[];
  enabled: boolean;
}

export interface ConditionTrace {
  field: string;
  operator: string;
  expected: unknown;
  value_ref?: string;
  actual: unknown;
  matched: boolean;
}

export interface PolicyTrace {
  policy_id: number;
  policy_code: string;
  policy_name: string;
  effect: 'allow' | 'deny';
  priority: number;
  condition_logic: 'AND' | 'OR';
  matched: boolean;
  condition_traces: ConditionTrace[];
}

export interface Decision {
  allowed: boolean;
  effect: 'allow' | 'deny' | 'default_deny';
  matched_policy_code?: string;
  matched_policy_name?: string;
  reason: string;
  evaluations: PolicyTrace[];
}

export interface DocumentItem {
  id: number;
  tenant_id: number;
  title: string;
  doc_type: string;
  department: string;
  region: string;
  classification: string;
  amount: number;
  status: string;
  owner_id: number;
  owner_name: string;
  content: string;
  attributes: Record<string, unknown>;
}

export interface DocumentWithAccess extends DocumentItem {
  readable: boolean;
  allowed_actions: string[];
  action_decisions: Record<string, Decision>;
}

export interface DocumentPayload {
  title: string;
  doc_type: string;
  department: string;
  region: string;
  classification: string;
  amount: number;
  status: string;
  content: string;
  attributes?: Record<string, unknown>;
}

export interface PolicyPayload {
  code?: string;
  name: string;
  description: string;
  effect: 'allow' | 'deny';
  priority: number;
  resource_type: string;
  actions: string[];
  condition_logic: 'AND' | 'OR';
  conditions: PolicyCondition[];
  enabled: boolean;
}

export interface CreateUserPayload {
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
  attributes?: Record<string, unknown>;
}

export interface UpdateUserPayload {
  nickname: string;
  email: string;
  password?: string;
  status: number;
  department: string;
  region: string;
  level: number;
  clearance: string;
  is_admin: boolean;
  mfa_enabled: boolean;
  attributes?: Record<string, unknown>;
}

export interface SimulatePayload {
  user_id?: number;
  subject?: Record<string, unknown>;
  resource_type: string;
  document_id?: number;
  resource?: Record<string, unknown>;
  action: string;
  env?: Record<string, unknown>;
}

export interface SimulateResult {
  request: {
    subject: Record<string, unknown>;
    resource_type: string;
    resource: Record<string, unknown>;
    action: string;
    env: Record<string, unknown>;
  };
  decision: Decision;
}

export function fetchDocumentsApi(includeDenied = false) {
  const qs = includeDenied ? '?include_denied=true' : '';
  return request<{ items: DocumentWithAccess[]; env: EnvContext }>(`/api/documents${qs}`);
}

export function createDocumentApi(body: DocumentPayload) {
  return request<{ document: DocumentItem; decision: Decision }>('/api/documents', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateDocumentApi(id: number, body: DocumentPayload) {
  return request<{ document: DocumentItem; decision: Decision }>(`/api/documents/${id}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function approveDocumentApi(id: number) {
  return request<{ document: DocumentItem; decision: Decision }>(`/api/documents/${id}/approve`, {
    method: 'POST',
  });
}

export function exportDocumentApi(id: number) {
  return request<{ exported_at: string; document: DocumentItem; decision: Decision }>(`/api/documents/${id}/export`, {
    method: 'POST',
  });
}

export function deleteDocumentApi(id: number) {
  return request<{ decision: Decision }>(`/api/documents/${id}`, {
    method: 'DELETE',
  });
}

export function fetchPoliciesApi() {
  return request<PolicyItem[]>('/api/policies');
}

export function createPolicyApi(body: PolicyPayload) {
  return request<PolicyItem>('/api/policies', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updatePolicyApi(id: number, body: PolicyPayload) {
  return request<PolicyItem>(`/api/policies/${id}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function deletePolicyApi(id: number) {
  return request<null>(`/api/policies/${id}`, {
    method: 'DELETE',
  });
}

export function simulateAbacApi(body: SimulatePayload) {
  return request<SimulateResult>('/api/abac/simulate', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function fetchUsersApi() {
  return request<UserProfile[]>('/api/users');
}

export function createUserApi(body: CreateUserPayload) {
  return request<UserProfile>('/api/users', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateUserApi(id: number, body: UpdateUserPayload) {
  return request<UserProfile>(`/api/users/${id}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function deleteUserApi(id: number) {
  return request<null>(`/api/users/${id}`, {
    method: 'DELETE',
  });
}
