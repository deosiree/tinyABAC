import type { DocumentItem, PolicyItem, UserProfile } from '../api/abac';

export interface DemoAccount {
  label: string;
  tenantCode: string;
  username: string;
  password: string;
  badges: string[];
  desc: string;
}

export interface SimulatorPreset {
  id: string;
  title: string;
  desc: string;
  expected: 'ALLOW' | 'DENY';
  username: string;
  documentTitleKeyword: string;
  action: 'read' | 'update' | 'approve' | 'export' | 'delete';
  env: {
    hour: number;
    network: 'intranet' | 'external';
    mfa_verified: boolean;
  };
}

export const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    label: '安全管理员',
    tenantCode: 'default',
    username: 'admin',
    password: 'admin123',
    badges: ['安全部', '全大区', 'L5', '绝密', 'Admin'],
    desc: '可管理策略、用户与单据（仍受高优先级安全 Deny 约束）',
  },
  {
    label: '华东·财务·初级',
    tenantCode: 'default',
    username: 'east_fin_jr',
    password: 'demo123',
    badges: ['财务', '华东', 'L1', '内部'],
    desc: '可看华东财务单据，仅可审批 <= ¥10,000 报销单',
  },
  {
    label: '华东·财务·高级',
    tenantCode: 'default',
    username: 'east_fin_sr',
    password: 'demo123',
    badges: ['财务', '华东', 'L3', '机密', 'MFA'],
    desc: '可审批华东 <= ¥50,000 单据、内网导出、只读策略中心',
  },
  {
    label: '华南·销售·高级',
    tenantCode: 'default',
    username: 'south_sales_sr',
    password: 'demo123',
    badges: ['销售', '华南', 'L3', '机密', 'MFA'],
    desc: '同大区同部门数据隔离：仅见华南销售单据与公开手册',
  },
  {
    label: '华北·研发·中级',
    tenantCode: 'default',
    username: 'north_eng_mid',
    password: 'demo123',
    badges: ['研发', '华北', 'L2', '内部', 'MFA'],
    desc: '仅见华北研发单据与公开手册，无审批/导出权限',
  },
  {
    label: '总部·财务总监',
    tenantCode: 'default',
    username: 'hq_director',
    password: 'demo123',
    badges: ['财务', '全大区', 'L4', '绝密', 'MFA'],
    desc: '跨大区审批不限金额财务单据（需 MFA + 工作时间）',
  },
  {
    label: '华东·实习生',
    tenantCode: 'default',
    username: 'intern',
    password: 'demo123',
    badges: ['销售', '华东', 'L0', '公开'],
    desc: '仅可见公开文档 + 编辑/删除本人起草的草稿单据',
  },
  {
    label: 'Acme 租户管理员',
    tenantCode: 'acme',
    username: 'acme_admin',
    password: 'admin123',
    badges: ['Acme 租户', 'Admin', '多租户隔离'],
    desc: '独立租户数据与策略隔离验证',
  },
];

export const SIMULATOR_PRESETS: SimulatorPreset[] = [
  {
    id: 'jr-approve-small',
    title: '① 华东初级财务审批 ¥4,800 报销单（工作时间）',
    desc: '验证跨属性 subject.region == resource.region 与金额 <= 10,000',
    expected: 'ALLOW',
    username: 'east_fin_jr',
    documentTitleKeyword: 'EXP-2026-001',
    action: 'approve',
    env: { hour: 10, network: 'intranet', mfa_verified: false },
  },
  {
    id: 'jr-approve-over-limit',
    title: '② 华东初级财务越额审批 ¥38,000 采购单',
    desc: '金额超过初级审批阈值 ¥10,000，默认拒绝',
    expected: 'DENY',
    username: 'east_fin_jr',
    documentTitleKeyword: 'EXP-2026-019',
    action: 'approve',
    env: { hour: 10, network: 'intranet', mfa_verified: false },
  },
  {
    id: 'sr-export-external-deny',
    title: '③ 华东高级财务在外网导出机密采购单',
    desc: '验证显式拒绝优先（deny-overrides）：外网禁止导出 confidential 单据',
    expected: 'DENY',
    username: 'east_fin_sr',
    documentTitleKeyword: 'EXP-2026-019',
    action: 'export',
    env: { hour: 14, network: 'external', mfa_verified: true },
  },
  {
    id: 'director-after-hours-deny',
    title: '④ 总部财务总监在 22:00 非工作时间审批',
    desc: '验证时间窗环境属性（OR 条件：hour < 9 OR hour > 18）',
    expected: 'DENY',
    username: 'hq_director',
    documentTitleKeyword: 'EXP-2026-088',
    action: 'approve',
    env: { hour: 22, network: 'intranet', mfa_verified: true },
  },
  {
    id: 'secret-no-mfa-deny',
    title: '⑤ 未验证 MFA 访问绝密并购单',
    desc: '验证环境属性 mfa_verified=false 触发高优先级 Deny 拦截',
    expected: 'DENY',
    username: 'hq_director',
    documentTitleKeyword: 'EXP-2026-088',
    action: 'read',
    env: { hour: 11, network: 'intranet', mfa_verified: false },
  },
  {
    id: 'intern-edit-own-draft',
    title: '⑥ 实习生编辑本人起草的报价单草稿',
    desc: '验证资源所有权规则：resource.owner_id == subject.id 且 status == draft',
    expected: 'ALLOW',
    username: 'intern',
    documentTitleKeyword: '实习生起草',
    action: 'update',
    env: { hour: 15, network: 'intranet', mfa_verified: false },
  },
];

export const SEED_USERS: Array<UserProfile & { tenant_code: string; password: string }> = [
  {
    id: 1, tenant_id: 1, tenant_code: 'default', username: 'admin', password: 'admin123',
    nickname: '安全管理员', email: 'admin@nebula.test', status: 1,
    department: 'security', region: 'all', level: 5, clearance: 'secret', is_admin: true, mfa_enabled: true,
    attributes: { title: '安全架构师', cost_center: 'HQ-SEC' },
  },
  {
    id: 2, tenant_id: 1, tenant_code: 'default', username: 'east_fin_jr', password: 'demo123',
    nickname: '林小悦（华东·财务·初级）', email: 'east.fin.jr@nebula.test', status: 1,
    department: 'finance', region: 'east', level: 1, clearance: 'internal', is_admin: false, mfa_enabled: false,
    attributes: { title: '初级财务专员', cost_center: 'EAST-FIN' },
  },
  {
    id: 3, tenant_id: 1, tenant_code: 'default', username: 'east_fin_sr', password: 'demo123',
    nickname: '陈明轩（华东·财务·高级）', email: 'east.fin.sr@nebula.test', status: 1,
    department: 'finance', region: 'east', level: 3, clearance: 'confidential', is_admin: false, mfa_enabled: true,
    attributes: { title: '高级财务经理', cost_center: 'EAST-FIN' },
  },
  {
    id: 4, tenant_id: 1, tenant_code: 'default', username: 'south_sales_sr', password: 'demo123',
    nickname: '周景行（华南·销售·高级）', email: 'south.sales.sr@nebula.test', status: 1,
    department: 'sales', region: 'south', level: 3, clearance: 'confidential', is_admin: false, mfa_enabled: true,
    attributes: { title: '华南大区高级销售', cost_center: 'SOUTH-SLS' },
  },
  {
    id: 5, tenant_id: 1, tenant_code: 'default', username: 'north_eng_mid', password: 'demo123',
    nickname: '赵启辰（华北·研发·中级）', email: 'north.eng.mid@nebula.test', status: 1,
    department: 'engineering', region: 'north', level: 2, clearance: 'internal', is_admin: false, mfa_enabled: true,
    attributes: { title: '后端工程师', cost_center: 'NORTH-ENG' },
  },
  {
    id: 6, tenant_id: 1, tenant_code: 'default', username: 'hq_director', password: 'demo123',
    nickname: '沈知远（总部·财务总监）', email: 'director@nebula.test', status: 1,
    department: 'finance', region: 'all', level: 4, clearance: 'secret', is_admin: false, mfa_enabled: true,
    attributes: { title: '财务总监', cost_center: 'HQ-FIN' },
  },
  {
    id: 7, tenant_id: 1, tenant_code: 'default', username: 'intern', password: 'demo123',
    nickname: '陆安（华东·实习生）', email: 'intern@nebula.test', status: 1,
    department: 'sales', region: 'east', level: 0, clearance: 'public', is_admin: false, mfa_enabled: false,
    attributes: { title: '销售实习生', cost_center: 'EAST-SLS' },
  },
  {
    id: 8, tenant_id: 2, tenant_code: 'acme', username: 'acme_admin', password: 'admin123',
    nickname: 'Acme 安全管理员', email: 'admin@acme.test', status: 1,
    department: 'security', region: 'all', level: 5, clearance: 'secret', is_admin: true, mfa_enabled: true,
    attributes: { title: '租户管理员' },
  },
];

export const SEED_POLICIES: PolicyItem[] = [
  {
    id: 1, tenant_id: 1, code: 'deny-confidential-external', name: '禁止外网导出机密或绝密单据',
    description: '显式拒绝优先（deny-overrides）：无论职级多高，处于外网环境时一律禁止导出机密/绝密数据。',
    effect: 'deny', priority: 200, resource_type: 'document', actions: ['export'], condition_logic: 'AND',
    conditions: [
      { field: 'resource.classification', operator: 'in', value: ['confidential', 'secret'] },
      { field: 'env.network', operator: 'eq', value: 'external' },
    ],
    enabled: true,
  },
  {
    id: 2, tenant_id: 1, code: 'deny-secret-without-mfa', name: '未通过 MFA 禁止访问绝密单据',
    description: '环境属性强校验：访问、审批或导出 secret 密级单据必须完成 MFA 验证。',
    effect: 'deny', priority: 195, resource_type: 'document', actions: ['read', 'approve', 'export'], condition_logic: 'AND',
    conditions: [
      { field: 'resource.classification', operator: 'eq', value: 'secret' },
      { field: 'env.mfa_verified', operator: 'eq', value: false },
    ],
    enabled: true,
  },
  {
    id: 3, tenant_id: 1, code: 'deny-approve-after-hours', name: '非工作时间禁止执行审批',
    description: '时间窗环境策略：仅允许在 09:00-18:00 工作时段内审批单据（OR 条件组合演示）。',
    effect: 'deny', priority: 190, resource_type: 'document', actions: ['approve'], condition_logic: 'OR',
    conditions: [
      { field: 'env.hour', operator: 'lt', value: 9 },
      { field: 'env.hour', operator: 'gt', value: 18 },
    ],
    enabled: true,
  },
  {
    id: 4, tenant_id: 1, code: 'allow-admin-all', name: '安全管理员全量管理权限',
    description: '具备 is_admin=true 属性的主体可管理策略、用户与单据（仍受高优先级安全 Deny 策略约束）。',
    effect: 'allow', priority: 100, resource_type: '*', actions: ['*'], condition_logic: 'AND',
    conditions: [{ field: 'subject.is_admin', operator: 'eq', value: true }],
    enabled: true,
  },
  {
    id: 5, tenant_id: 1, code: 'allow-director-finance-full', name: '财务总监跨大区查看、审批与导出',
    description: '总部财务总监（department=finance 且 level>=4）可跨大区审批任意金额财务单据并在内网导出。',
    effect: 'allow', priority: 85, resource_type: 'document', actions: ['read', 'approve', 'export'], condition_logic: 'AND',
    conditions: [
      { field: 'subject.department', operator: 'eq', value: 'finance' },
      { field: 'subject.level', operator: 'gte', value: 4 },
      { field: 'resource.department', operator: 'eq', value: 'finance' },
    ],
    enabled: true,
  },
  {
    id: 6, tenant_id: 1, code: 'allow-finance-sr-approve', name: '同大区高级财务审批 <= 50,000 元单据',
    description: '跨属性比较：subject.region == resource.region，无需按每个大区建角色。',
    effect: 'allow', priority: 80, resource_type: 'document', actions: ['approve'], condition_logic: 'AND',
    conditions: [
      { field: 'subject.department', operator: 'eq', value: 'finance' },
      { field: 'subject.region', operator: 'eq', value_ref: 'resource.region' },
      { field: 'subject.level', operator: 'gte', value: 3 },
      { field: 'resource.amount', operator: 'lte', value: 50000 },
    ],
    enabled: true,
  },
  {
    id: 7, tenant_id: 1, code: 'allow-finance-jr-approve', name: '同大区初级财务审批 <= 10,000 元报销单',
    description: '金额阈值 + 大区属性 + 单据类型联合判定，精准替代“华东区-财务-初级”这类组合角色。',
    effect: 'allow', priority: 75, resource_type: 'document', actions: ['approve'], condition_logic: 'AND',
    conditions: [
      { field: 'subject.department', operator: 'eq', value: 'finance' },
      { field: 'subject.region', operator: 'eq', value_ref: 'resource.region' },
      { field: 'subject.level', operator: 'gte', value: 1 },
      { field: 'resource.type', operator: 'eq', value: 'expense' },
      { field: 'resource.amount', operator: 'lte', value: 10000 },
    ],
    enabled: true,
  },
  {
    id: 8, tenant_id: 1, code: 'allow-senior-intranet-export', name: '高级员工内网导出本部门非绝密单据',
    description: '组合主体职级、同部门匹配、资源密级与内网环境属性。',
    effect: 'allow', priority: 72, resource_type: 'document', actions: ['export'], condition_logic: 'AND',
    conditions: [
      { field: 'subject.level', operator: 'gte', value: 3 },
      { field: 'subject.department', operator: 'eq', value_ref: 'resource.department' },
      { field: 'resource.classification', operator: 'in', value: ['public', 'internal', 'confidential'] },
      { field: 'env.network', operator: 'eq', value: 'intranet' },
    ],
    enabled: true,
  },
  {
    id: 9, tenant_id: 1, code: 'allow-owner-draft-manage', name: '单据创建者可查看、编辑与删除自己的草稿',
    description: '资源所有权规则：resource.owner_id == subject.id 且单据仍处于 draft 状态。',
    effect: 'allow', priority: 70, resource_type: 'document', actions: ['read', 'update', 'delete'], condition_logic: 'AND',
    conditions: [
      { field: 'resource.owner_id', operator: 'eq', value_ref: 'subject.id' },
      { field: 'resource.status', operator: 'eq', value: 'draft' },
    ],
    enabled: true,
  },
  {
    id: 10, tenant_id: 1, code: 'allow-same-region-dept-read', name: '同大区同部门查看非绝密单据',
    description: '一条动态属性策略覆盖全部「大区 × 部门」数据隔离组合。',
    effect: 'allow', priority: 60, resource_type: 'document', actions: ['read'], condition_logic: 'AND',
    conditions: [
      { field: 'subject.region', operator: 'eq', value_ref: 'resource.region' },
      { field: 'subject.department', operator: 'eq', value_ref: 'resource.department' },
      { field: 'resource.classification', operator: 'in', value: ['public', 'internal', 'confidential'] },
    ],
    enabled: true,
  },
  {
    id: 11, tenant_id: 1, code: 'allow-public-read', name: '全员可查看公开级别单据',
    description: '任意登录员工（含实习生）均可读取 classification=public 的公告与制度。',
    effect: 'allow', priority: 50, resource_type: 'document', actions: ['read'], condition_logic: 'AND',
    conditions: [{ field: 'resource.classification', operator: 'eq', value: 'public' }],
    enabled: true,
  },
  {
    id: 12, tenant_id: 1, code: 'allow-regular-create-doc', name: '正式员工可新建业务单据',
    description: '职级 >= 1（非实习生）可创建新单据。',
    effect: 'allow', priority: 45, resource_type: 'document', actions: ['create'], condition_logic: 'AND',
    conditions: [{ field: 'subject.level', operator: 'gte', value: 1 }],
    enabled: true,
  },
  {
    id: 13, tenant_id: 1, code: 'allow-senior-view-policies', name: '高级员工可只读查看策略中心',
    description: 'level >= 3 的业务负责人可透明查看生效策略。',
    effect: 'allow', priority: 40, resource_type: 'policy', actions: ['read'], condition_logic: 'AND',
    conditions: [{ field: 'subject.level', operator: 'gte', value: 3 }],
    enabled: true,
  },
  {
    id: 14, tenant_id: 1, code: 'allow-all-simulator', name: '全员可使用策略模拟沙箱',
    description: '便于开发与业务同学随时做 What-If 策略推演与决策溯源。',
    effect: 'allow', priority: 30, resource_type: 'simulator', actions: ['use'], condition_logic: 'AND',
    conditions: [],
    enabled: true,
  },
  {
    id: 15, tenant_id: 2, code: 'acme-allow-admin', name: 'Acme 管理员全量权限',
    description: '多租户隔离验证：该策略仅在 acme 租户内生效。',
    effect: 'allow', priority: 100, resource_type: '*', actions: ['*'], condition_logic: 'AND',
    conditions: [{ field: 'subject.is_admin', operator: 'eq', value: true }],
    enabled: true,
  },
];

export const SEED_DOCUMENTS: DocumentItem[] = [
  {
    id: 1, tenant_id: 1, title: '华东区 Q4 差旅报销单 #EXP-2026-001', doc_type: 'expense',
    department: 'finance', region: 'east', classification: 'internal', amount: 4800, status: 'pending',
    owner_id: 2, owner_name: '林小悦（华东·财务·初级）',
    content: '华东区客户拜访高铁票与住宿报销，总额 ¥4,800，处于初级财务审批权限内。',
    attributes: { fiscal_quarter: '2026-Q4', project: 'EAST-OPS' },
  },
  {
    id: 2, tenant_id: 1, title: '华东区年度云资源采购单 #EXP-2026-019', doc_type: 'expense',
    department: 'finance', region: 'east', classification: 'confidential', amount: 38000, status: 'pending',
    owner_id: 3, owner_name: '陈明轩（华东·财务·高级）',
    content: '华东生产集群云资源续费，总额 ¥38,000（需高级财务审批，外网严禁导出）。',
    attributes: { fiscal_quarter: '2026-Q4', vendor: 'CloudCorp' },
  },
  {
    id: 3, tenant_id: 1, title: '华东区战略并购预付款审批 #EXP-2026-088', doc_type: 'expense',
    department: 'finance', region: 'east', classification: 'secret', amount: 280000, status: 'pending',
    owner_id: 6, owner_name: '沈知远（总部·财务总监）',
    content: '绝密级并购尽调与预付款方案，总额 ¥280,000（需总监及以上 + MFA 验证）。',
    attributes: { fiscal_quarter: '2026-Q4', board_approval: true },
  },
  {
    id: 4, tenant_id: 1, title: '华南区头部客户年度签约合同 #CON-2026-102', doc_type: 'contract',
    department: 'sales', region: 'south', classification: 'confidential', amount: 65000, status: 'pending',
    owner_id: 4, owner_name: '周景行（华南·销售·高级）',
    content: '华南区大客户 SaaS 年度订阅框架合同（跨大区隔离：华东财务不可见）。',
    attributes: { customer_tier: 'enterprise' },
  },
  {
    id: 5, tenant_id: 1, title: '华南区渠道展会费用草稿 #EXP-2026-115', doc_type: 'expense',
    department: 'sales', region: 'south', classification: 'internal', amount: 3200, status: 'draft',
    owner_id: 4, owner_name: '周景行（华南·销售·高级）',
    content: '草稿状态单据：仅创建者本人可编辑或删除。',
    attributes: { event: 'ShenzhenTechExpo' },
  },
  {
    id: 6, tenant_id: 1, title: '华北区分布式架构演进白皮书 #RPT-2026-041', doc_type: 'report',
    department: 'engineering', region: 'north', classification: 'internal', amount: 0, status: 'approved',
    owner_id: 5, owner_name: '赵启辰（华北·研发·中级）',
    content: '华北研发中心微服务治理与容灾改造技术方案。',
    attributes: { tech_domain: 'platform' },
  },
  {
    id: 7, tenant_id: 1, title: '华北区核心密钥轮换与 KMS 规范 #RPT-2026-099', doc_type: 'report',
    department: 'engineering', region: 'north', classification: 'secret', amount: 0, status: 'approved',
    owner_id: 1, owner_name: '安全管理员',
    content: '绝密安全基线文档：未开启 MFA 时即使管理员也会被高优先级 Deny 策略拦截。',
    attributes: { compliance: 'ISO27001' },
  },
  {
    id: 8, tenant_id: 1, title: '2026 全员差旅与报销合规手册（公开）', doc_type: 'report',
    department: 'general', region: 'all', classification: 'public', amount: 0, status: 'approved',
    owner_id: 1, owner_name: '安全管理员',
    content: '公开制度文档：包含实习生在内的全员均可查阅。',
    attributes: { version: '2026.1' },
  },
  {
    id: 9, tenant_id: 1, title: '华东区新客报价单草稿（实习生起草）', doc_type: 'contract',
    department: 'sales', region: 'east', classification: 'internal', amount: 12000, status: 'draft',
    owner_id: 7, owner_name: '陆安（华东·实习生）',
    content: '演示所有权策略：实习生虽无法新建正式单据，但对自己名下草稿具备编辑与删除权限。',
    attributes: { source: 'inbound' },
  },
  {
    id: 10, tenant_id: 2, title: 'Acme 独立租户年度预算单 #ACME-001', doc_type: 'expense',
    department: 'finance', region: 'east', classification: 'confidential', amount: 15000, status: 'pending',
    owner_id: 8, owner_name: 'Acme 安全管理员',
    content: '用于验证多租户数据隔离：default 租户的管理员也无法看到此单据。',
    attributes: { tenant_check: true },
  },
];

export const mockAdminUser: UserProfile = {
  id: 1,
  tenant_id: 1,
  username: 'admin',
  nickname: '安全管理员',
  email: 'admin@nebula.test',
  status: 1,
  department: 'security',
  region: 'all',
  level: 5,
  clearance: 'secret',
  is_admin: true,
  mfa_enabled: true,
  attributes: { title: '安全架构师' },
};

export const mockAdminCapabilities = [
  'dashboard:view',
  'document:list',
  'document:create',
  'policy:read',
  'policy:manage',
  'user:read',
  'user:manage',
  'simulator:use',
];
