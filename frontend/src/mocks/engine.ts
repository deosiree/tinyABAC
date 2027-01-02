import type { ConditionTrace, Decision, PolicyCondition, PolicyItem, PolicyTrace } from '../api/abac';

export interface AbacRequest {
  subject: Record<string, unknown>;
  resource_type: string;
  resource: Record<string, unknown>;
  action: string;
  env: Record<string, unknown>;
}

/**
 * 与后端 Go `internal/abac/engine.go` 语义完全对齐的纯 TypeScript PDP 引擎。
 * 供前端 Mock 模式和单元测试使用，实现零后端启动即可完整体验 ABAC 四维决策与溯源。
 */
export function evaluatePolicies(policies: PolicyItem[], req: AbacRequest): Decision {
  const candidates = policies
    .filter((p) => p.enabled)
    .filter((p) => p.resource_type === '*' || p.resource_type === req.resource_type)
    .filter((p) => p.actions.includes('*') || p.actions.includes(req.action))
    .sort((a, b) => (b.priority !== a.priority ? b.priority - a.priority : a.id - b.id));

  const ctxData: Record<string, unknown> = {
    subject: req.subject || {},
    resource: req.resource || {},
    env: req.env || {},
    action: req.action,
  };

  const traces: PolicyTrace[] = [];
  let matchedDeny: PolicyItem | null = null;
  let matchedAllow: PolicyItem | null = null;

  for (const p of candidates) {
    const logic = p.condition_logic === 'OR' ? 'OR' : 'AND';
    const { matched, conditionTraces } = evalConditions(p.conditions || [], logic, ctxData);

    traces.push({
      policy_id: p.id,
      policy_code: p.code,
      policy_name: p.name,
      effect: p.effect,
      priority: p.priority,
      condition_logic: logic,
      matched,
      condition_traces: conditionTraces,
    });

    if (!matched) continue;
    if (p.effect === 'deny' && !matchedDeny) {
      matchedDeny = p;
    }
    if (p.effect === 'allow' && !matchedAllow) {
      matchedAllow = p;
    }
  }

  if (matchedDeny) {
    return {
      allowed: false,
      effect: 'deny',
      matched_policy_code: matchedDeny.code,
      matched_policy_name: matchedDeny.name,
      reason: `命中显式拒绝策略 [${matchedDeny.code}] ${matchedDeny.name}`,
      evaluations: traces,
    };
  }

  if (matchedAllow) {
    return {
      allowed: true,
      effect: 'allow',
      matched_policy_code: matchedAllow.code,
      matched_policy_name: matchedAllow.name,
      reason: `命中允许策略 [${matchedAllow.code}] ${matchedAllow.name}`,
      evaluations: traces,
    };
  }

  return {
    allowed: false,
    effect: 'default_deny',
    reason: `未命中任何允许策略（默认拒绝：${req.resource_type}:${req.action}）`,
    evaluations: traces,
  };
}

function evalConditions(
  conds: PolicyCondition[],
  logic: 'AND' | 'OR',
  ctxData: Record<string, unknown>,
): { matched: boolean; conditionTraces: ConditionTrace[] } {
  if (conds.length === 0) {
    return { matched: true, conditionTraces: [] };
  }

  const conditionTraces: ConditionTrace[] = [];
  let allMatched = true;
  let anyMatched = false;

  for (const c of conds) {
    const actualRes = resolveAttr(ctxData, c.field);
    const expectedRes = c.value_ref ? resolveAttr(ctxData, c.value_ref) : { ok: true, value: c.value };

    const matched = actualRes.ok && expectedRes.ok ? evalOperator(c.operator, actualRes.value, expectedRes.value) : false;

    conditionTraces.push({
      field: c.field,
      operator: c.operator,
      expected: expectedRes.value,
      value_ref: c.value_ref,
      actual: actualRes.value,
      matched,
    });

    if (matched) anyMatched = true;
    else allMatched = false;
  }

  return {
    matched: logic === 'OR' ? anyMatched : allMatched,
    conditionTraces,
  };
}

function resolveAttr(root: Record<string, unknown>, path: string): { ok: boolean; value: unknown } {
  const parts = path.trim().split('.').filter(Boolean);
  if (parts.length === 0) return { ok: false, value: undefined };
  let curr: unknown = root;
  for (const part of parts) {
    if (curr && typeof curr === 'object' && part in (curr as Record<string, unknown>)) {
      curr = (curr as Record<string, unknown>)[part];
    } else {
      return { ok: false, value: undefined };
    }
  }
  return { ok: true, value: curr };
}

function evalOperator(op: string, actual: unknown, expected: unknown): boolean {
  switch (op.toLowerCase()) {
    case 'eq':
      return valuesEqual(actual, expected);
    case 'neq':
      return !valuesEqual(actual, expected);
    case 'gt':
      return typeof actual === 'number' && typeof expected === 'number' && actual > expected;
    case 'gte':
      return typeof actual === 'number' && typeof expected === 'number' && actual >= expected;
    case 'lt':
      return typeof actual === 'number' && typeof expected === 'number' && actual < expected;
    case 'lte':
      return typeof actual === 'number' && typeof expected === 'number' && actual <= expected;
    case 'in':
      return Array.isArray(expected) && expected.some((item) => valuesEqual(item, actual));
    case 'not_in':
      return Array.isArray(expected) && !expected.some((item) => valuesEqual(item, actual));
    case 'contains':
      if (typeof actual === 'string' && typeof expected === 'string') {
        return actual.includes(expected);
      }
      if (Array.isArray(actual)) {
        return actual.some((item) => valuesEqual(item, expected));
      }
      return false;
    default:
      return false;
  }
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') {
    return Math.abs(a - b) < 1e-9;
  }
  return a === b;
}
