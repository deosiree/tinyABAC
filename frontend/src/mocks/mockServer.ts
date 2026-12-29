import type {
  CreateUserPayload,
  Decision,
  DocumentItem,
  DocumentPayload,
  DocumentWithAccess,
  EnvContext,
  PolicyItem,
  PolicyPayload,
  SimulatePayload,
  UpdateUserPayload,
  UserProfile,
} from '../api/abac';
import { evaluatePolicies } from './engine';
import { SEED_DOCUMENTS, SEED_POLICIES, SEED_USERS } from './fixtures';

interface MockUserRecord extends UserProfile {
  tenant_code: string;
  password: string;
}

class MockDatabase {
  users: MockUserRecord[] = [];
  policies: PolicyItem[] = [];
  documents: DocumentItem[] = [];
  nextUserId = 100;
  nextPolicyId = 100;
  nextDocId = 100;

  constructor() {
    this.reset();
  }

  reset() {
    this.users = structuredClone(SEED_USERS);
    this.policies = structuredClone(SEED_POLICIES);
    this.documents = structuredClone(SEED_DOCUMENTS);
    this.nextUserId = 100;
    this.nextPolicyId = 100;
    this.nextDocId = 100;
  }
}

export const mockDb = new MockDatabase();

export class MockHttpError extends Error {
  status: number;
  decision?: Decision;

  constructor(status: number, message: string, decision?: Decision) {
    super(message);
    this.status = status;
    this.decision = decision;
  }
}

function toSubjectMap(u: UserProfile): Record<string, unknown> {
  return {
    ...(u.attributes || {}),
    id: u.id,
    tenant_id: u.tenant_id,
    username: u.username,
    department: u.department,
    region: u.region,
    level: u.level,
    clearance: u.clearance,
    is_admin: u.is_admin,
    mfa_enabled: u.mfa_enabled,
  };
}

function toResourceMap(d: DocumentItem): Record<string, unknown> {
  return {
    ...(d.attributes || {}),
    id: d.id,
    tenant_id: d.tenant_id,
    type: d.doc_type,
    doc_type: d.doc_type,
    department: d.department,
    region: d.region,
    classification: d.classification,
    amount: d.amount,
    status: d.status,
    owner_id: d.owner_id,
  };
}

function stripSecret(u: MockUserRecord): UserProfile {
  const { password: _p, tenant_code: _tc, ...profile } = u;
  return structuredClone(profile);
}

function buildEnv(headers: Headers, user?: UserProfile): EnvContext {
  const now = new Date();
  let hour = now.getHours();
  let network: 'intranet' | 'external' = 'intranet';
  let mfa_verified = Boolean(user?.mfa_enabled);

  const hHdr = headers.get('X-ABAC-Env-Hour');
  if (hHdr !== null && hHdr !== '') {
    const parsed = Number(hHdr);
    if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 23) {
      hour = parsed;
    }
  }
  const netHdr = headers.get('X-ABAC-Env-Network');
  if (netHdr === 'intranet' || netHdr === 'external') {
    network = netHdr;
  }
  const mfaHdr = headers.get('X-ABAC-Env-MFA');
  if (mfaHdr === 'true' || mfaHdr === 'false') {
    mfa_verified = mfaHdr === 'true';
  }

  const weekday = now.getDay() === 0 ? 7 : now.getDay();
  return {
    hour,
    weekday,
    is_workday: weekday >= 1 && weekday <= 5,
    ip: network === 'intranet' ? '127.0.0.1' : '203.0.113.42',
    network,
    mfa_verified,
    time: now.toISOString(),
  };
}

function computeCapabilities(tenantId: number, user: UserProfile, env: EnvContext): string[] {
  const policies = mockDb.policies.filter((p) => p.tenant_id === tenantId);
  const subject = toSubjectMap(user);
  const checks: Array<[string, string, string]> = [
    ['document:create', 'document', 'create'],
    ['policy:read', 'policy', 'read'],
    ['policy:manage', 'policy', 'manage'],
    ['user:read', 'user', 'read'],
    ['user:manage', 'user', 'manage'],
    ['simulator:use', 'simulator', 'use'],
  ];

  const caps = ['dashboard:view', 'document:list'];
  for (const [cap, resType, action] of checks) {
    const d = evaluatePolicies(policies, {
      subject,
      resource_type: resType,
      resource: {},
      action,
      env: env as unknown as Record<string, unknown>,
    });
    if (d.allowed) caps.push(cap);
  }
  return caps;
}

function getAuthenticatedUser(headers: Headers): MockUserRecord {
  const auth = headers.get('Authorization') || '';
  const match = auth.match(/^Bearer\s+mock_token_(\d+)$/);
  if (!match) {
    throw new MockHttpError(401, 'unauthenticated');
  }
  const uid = Number(match[1]);
  const user = mockDb.users.find((u) => u.id === uid && u.status === 1);
  if (!user) {
    throw new MockHttpError(401, 'unauthenticated');
  }
  return user;
}

function enforceAbac(
  user: MockUserRecord,
  env: EnvContext,
  resourceType: string,
  action: string,
  resource: Record<string, unknown> = {},
): Decision {
  const policies = mockDb.policies.filter((p) => p.tenant_id === user.tenant_id);
  const decision = evaluatePolicies(policies, {
    subject: toSubjectMap(user),
    resource_type: resourceType,
    resource,
    action,
    env: env as unknown as Record<string, unknown>,
  });
  if (!decision.allowed) {
    throw new MockHttpError(403, decision.reason, decision);
  }
  return decision;
}

/**
 * 内存级 Mock API 路由器：当开启 VITE_ENABLE_MOCK 或前端切换为本地 Mock 模式时，
 * 直接拦截 /api/* 请求并运行与后端完全一致的 ABAC 策略评估与租户隔离逻辑。
 */
export async function handleMockRequest<T>(url: string, init: RequestInit, headers: Headers): Promise<T> {
  const method = (init.method || 'GET').toUpperCase();
  const parsedUrl = new URL(url, 'http://mock.local');
  const path = parsedUrl.pathname;
  const body = init.body ? JSON.parse(String(init.body)) : undefined;

  // POST /api/auth/login
  if (method === 'POST' && path === '/api/auth/login') {
    const { tenant_code, username, password } = body as { tenant_code: string; username: string; password: string };
    const found = mockDb.users.find(
      (u) => u.tenant_code === tenant_code && u.username === username && u.password === password,
    );
    if (!found) {
      throw new MockHttpError(401, 'invalid tenant, username, or password');
    }
    if (found.status !== 1) {
      throw new MockHttpError(403, 'tenant or user is disabled');
    }
    const profile = stripSecret(found);
    const env = buildEnv(headers, profile);
    const capabilities = computeCapabilities(found.tenant_id, profile, env);
    return {
      credential: { auth_mode: 'jwt', access_token: `mock_token_${found.id}`, expires_in: 7200 },
      user: profile,
      capabilities,
      env,
    } as T;
  }

  // POST /api/auth/logout
  if (method === 'POST' && path === '/api/auth/logout') {
    return null as T;
  }

  const user = getAuthenticatedUser(headers);
  const env = buildEnv(headers, user);
  const tenantPolicies = () => mockDb.policies.filter((p) => p.tenant_id === user.tenant_id);

  // GET /api/me
  if (method === 'GET' && path === '/api/me') {
    const profile = stripSecret(user);
    return {
      user: profile,
      capabilities: computeCapabilities(user.tenant_id, profile, env),
      env,
    } as T;
  }

  // GET /api/documents
  if (method === 'GET' && path === '/api/documents') {
    const includeDenied = parsedUrl.searchParams.get('include_denied') === 'true';
    const policies = tenantPolicies();
    const subject = toSubjectMap(user);
    const actions = ['read', 'update', 'approve', 'export', 'delete'];

    const items: DocumentWithAccess[] = [];
    for (const rawDoc of mockDb.documents.filter((d) => d.tenant_id === user.tenant_id)) {
      const doc = structuredClone(rawDoc);
      const resMap = toResourceMap(doc);
      const action_decisions: Record<string, Decision> = {};
      const allowed_actions: string[] = [];

      for (const act of actions) {
        const d = evaluatePolicies(policies, {
          subject,
          resource_type: 'document',
          resource: resMap,
          action: act,
          env: env as unknown as Record<string, unknown>,
        });
        action_decisions[act] = d;
        if (d.allowed) allowed_actions.push(act);
      }

      const readable = action_decisions.read.allowed;
      if (!readable && !includeDenied) continue;
      if (!readable) {
        doc.content = '【行级权限受限：当前主体属性或环境条件未通过 read 策略校验】';
      }
      items.push({ ...doc, readable, allowed_actions, action_decisions });
    }
    return { items, env } as T;
  }

  // POST /api/documents
  if (method === 'POST' && path === '/api/documents') {
    const decision = enforceAbac(user, env, 'document', 'create');
    const payload = body as DocumentPayload;
    const doc: DocumentItem = {
      id: mockDb.nextDocId++,
      tenant_id: user.tenant_id,
      title: payload.title.trim(),
      doc_type: payload.doc_type || 'expense',
      department: payload.department || user.department,
      region: payload.region || user.region,
      classification: payload.classification || 'internal',
      amount: Number(payload.amount) || 0,
      status: payload.status || 'draft',
      owner_id: user.id,
      owner_name: user.nickname || user.username,
      content: payload.content || '',
      attributes: payload.attributes || {},
    };
    mockDb.documents.push(doc);
    return { document: structuredClone(doc), decision } as T;
  }

  // Document item routes
  const docMatch = path.match(/^\/api\/documents\/(\d+)(?:\/(approve|export))?$/);
  if (docMatch) {
    const docId = Number(docMatch[1]);
    const subAction = docMatch[2];
    const doc = mockDb.documents.find((d) => d.id === docId && d.tenant_id === user.tenant_id);
    if (!doc) throw new MockHttpError(404, 'document not found');

    if (method === 'PUT' && !subAction) {
      const decision = enforceAbac(user, env, 'document', 'update', toResourceMap(doc));
      const payload = body as DocumentPayload;
      Object.assign(doc, {
        title: payload.title || doc.title,
        doc_type: payload.doc_type || doc.doc_type,
        department: payload.department || doc.department,
        region: payload.region || doc.region,
        classification: payload.classification || doc.classification,
        amount: Number(payload.amount) || 0,
        status: payload.status || doc.status,
        content: payload.content ?? doc.content,
      });
      return { document: structuredClone(doc), decision } as T;
    }

    if (method === 'POST' && subAction === 'approve') {
      const decision = enforceAbac(user, env, 'document', 'approve', toResourceMap(doc));
      doc.status = 'approved';
      return { document: structuredClone(doc), decision } as T;
    }

    if (method === 'POST' && subAction === 'export') {
      const decision = enforceAbac(user, env, 'document', 'export', toResourceMap(doc));
      return { exported_at: new Date().toISOString(), document: structuredClone(doc), decision } as T;
    }

    if (method === 'DELETE' && !subAction) {
      const decision = enforceAbac(user, env, 'document', 'delete', toResourceMap(doc));
      mockDb.documents = mockDb.documents.filter((d) => d.id !== doc.id);
      return { decision } as T;
    }
  }

  // Policies CRUD
  if (method === 'GET' && path === '/api/policies') {
    enforceAbac(user, env, 'policy', 'read');
    return structuredClone(
      tenantPolicies().sort((a, b) => (b.priority !== a.priority ? b.priority - a.priority : a.id - b.id)),
    ) as T;
  }

  if (method === 'POST' && path === '/api/policies') {
    enforceAbac(user, env, 'policy', 'manage');
    const payload = body as PolicyPayload;
    if (tenantPolicies().some((p) => p.code === payload.code)) {
      throw new MockHttpError(409, 'policy code already exists');
    }
    const created: PolicyItem = {
      id: mockDb.nextPolicyId++,
      tenant_id: user.tenant_id,
      code: (payload.code || '').trim(),
      name: payload.name.trim(),
      description: payload.description || '',
      effect: payload.effect,
      priority: Number(payload.priority) || 50,
      resource_type: payload.resource_type,
      actions: payload.actions,
      condition_logic: payload.condition_logic || 'AND',
      conditions: payload.conditions || [],
      enabled: payload.enabled ?? true,
    };
    mockDb.policies.push(created);
    return structuredClone(created) as T;
  }

  const policyMatch = path.match(/^\/api\/policies\/(\d+)$/);
  if (policyMatch) {
    const pid = Number(policyMatch[1]);
    const policy = mockDb.policies.find((p) => p.id === pid && p.tenant_id === user.tenant_id);
    if (!policy) throw new MockHttpError(404, 'policy not found');

    if (method === 'PUT') {
      enforceAbac(user, env, 'policy', 'manage');
      const payload = body as PolicyPayload;
      Object.assign(policy, {
        name: payload.name,
        description: payload.description,
        effect: payload.effect,
        priority: Number(payload.priority),
        resource_type: payload.resource_type,
        actions: payload.actions,
        condition_logic: payload.condition_logic,
        conditions: payload.conditions,
        enabled: payload.enabled,
      });
      return structuredClone(policy) as T;
    }

    if (method === 'DELETE') {
      enforceAbac(user, env, 'policy', 'manage');
      mockDb.policies = mockDb.policies.filter((p) => p.id !== pid);
      return null as T;
    }
  }

  // POST /api/abac/simulate
  if (method === 'POST' && path === '/api/abac/simulate') {
    enforceAbac(user, env, 'simulator', 'use');
    const payload = body as SimulatePayload;
    let subject: Record<string, unknown> = {};
    if (payload.user_id) {
      const targetUser = mockDb.users.find((u) => u.id === payload.user_id && u.tenant_id === user.tenant_id);
      if (targetUser) subject = toSubjectMap(targetUser);
    }
    subject = { ...subject, ...(payload.subject || {}) };

    let resource: Record<string, unknown> = {};
    if (payload.document_id && payload.resource_type === 'document') {
      const targetDoc = mockDb.documents.find((d) => d.id === payload.document_id && d.tenant_id === user.tenant_id);
      if (targetDoc) resource = toResourceMap(targetDoc);
    }
    resource = { ...resource, ...(payload.resource || {}) };

    const mergedEnv = { ...(env as unknown as Record<string, unknown>), ...(payload.env || {}) };
    const req = {
      subject,
      resource_type: payload.resource_type || 'document',
      resource,
      action: payload.action,
      env: mergedEnv,
    };
    const decision = evaluatePolicies(tenantPolicies(), req);
    return { request: req, decision } as T;
  }

  // Users CRUD
  if (method === 'GET' && path === '/api/users') {
    enforceAbac(user, env, 'user', 'read');
    return mockDb.users.filter((u) => u.tenant_id === user.tenant_id).map(stripSecret) as T;
  }

  if (method === 'POST' && path === '/api/users') {
    enforceAbac(user, env, 'user', 'manage');
    const payload = body as CreateUserPayload;
    if (mockDb.users.some((u) => u.tenant_id === user.tenant_id && u.username === payload.username)) {
      throw new MockHttpError(409, 'username already exists');
    }
    const created: MockUserRecord = {
      id: mockDb.nextUserId++,
      tenant_id: user.tenant_id,
      tenant_code: user.tenant_code,
      username: payload.username.trim(),
      password: payload.password,
      nickname: payload.nickname || payload.username,
      email: payload.email || '',
      status: payload.status ?? 1,
      department: payload.department || 'general',
      region: payload.region || 'east',
      level: Number(payload.level) || 0,
      clearance: payload.clearance || 'internal',
      is_admin: Boolean(payload.is_admin),
      mfa_enabled: Boolean(payload.mfa_enabled),
      attributes: payload.attributes || {},
    };
    mockDb.users.push(created);
    return stripSecret(created) as T;
  }

  const userMatch = path.match(/^\/api\/users\/(\d+)$/);
  if (userMatch) {
    const uid = Number(userMatch[1]);
    const target = mockDb.users.find((u) => u.id === uid && u.tenant_id === user.tenant_id);
    if (!target) throw new MockHttpError(404, 'user not found');

    if (method === 'PUT') {
      enforceAbac(user, env, 'user', 'manage');
      const payload = body as UpdateUserPayload;
      Object.assign(target, {
        nickname: payload.nickname,
        email: payload.email,
        status: payload.status,
        department: payload.department,
        region: payload.region,
        level: Number(payload.level),
        clearance: payload.clearance,
        is_admin: Boolean(payload.is_admin),
        mfa_enabled: Boolean(payload.mfa_enabled),
        attributes: payload.attributes ?? target.attributes,
      });
      if (payload.password) target.password = payload.password;
      return stripSecret(target) as T;
    }

    if (method === 'DELETE') {
      enforceAbac(user, env, 'user', 'manage');
      if (uid === user.id) throw new MockHttpError(400, 'cannot delete current login user');
      mockDb.users = mockDb.users.filter((u) => u.id !== uid);
      return null as T;
    }
  }

  throw new MockHttpError(404, `mock route not found: ${method} ${path}`);
}
