import { beforeEach, describe, expect, it } from 'vitest';
import { evaluatePolicies } from './engine';
import { SEED_DOCUMENTS, SEED_POLICIES, SEED_USERS } from './fixtures';
import { handleMockRequest, mockDb, MockHttpError } from './mockServer';

describe('Frontend ABAC PDP Engine & Mock Server parity', () => {
  beforeEach(() => {
    mockDb.reset();
  });

  const defaultPolicies = () => SEED_POLICIES.filter((p) => p.tenant_id === 1);
  const findUser = (username: string) => SEED_USERS.find((u) => u.username === username)!;
  const findDoc = (keyword: string) => SEED_DOCUMENTS.find((d) => d.title.includes(keyword))!;

  it('allows east junior finance to approve <= 10,000 expense during working hours, denies > 10,000', () => {
    const jr = findUser('east_fin_jr');
    const smallDoc = findDoc('EXP-2026-001');
    const bigDoc = findDoc('EXP-2026-019');

    const d1 = evaluatePolicies(defaultPolicies(), {
      subject: { ...jr },
      resource_type: 'document',
      resource: { ...smallDoc, type: smallDoc.doc_type },
      action: 'approve',
      env: { hour: 10, network: 'intranet', mfa_verified: false },
    });
    expect(d1.allowed).toBe(true);
    expect(d1.matched_policy_code).toBe('allow-finance-jr-approve');

    const d2 = evaluatePolicies(defaultPolicies(), {
      subject: { ...jr },
      resource_type: 'document',
      resource: { ...bigDoc, type: bigDoc.doc_type },
      action: 'approve',
      env: { hour: 10, network: 'intranet', mfa_verified: false },
    });
    expect(d2.allowed).toBe(false);
    expect(d2.effect).toBe('default_deny');
  });

  it('enforces deny-overrides when exporting confidential document on external network', () => {
    const sr = findUser('east_fin_sr');
    const doc = findDoc('EXP-2026-019');

    const d = evaluatePolicies(defaultPolicies(), {
      subject: { ...sr },
      resource_type: 'document',
      resource: { ...doc, type: doc.doc_type },
      action: 'export',
      env: { hour: 14, network: 'external', mfa_verified: true },
    });
    expect(d.allowed).toBe(false);
    expect(d.effect).toBe('deny');
    expect(d.matched_policy_code).toBe('deny-confidential-external');
  });

  it('denies after-hours approval (OR condition) and secret access without MFA', () => {
    const director = findUser('hq_director');
    const secretDoc = findDoc('EXP-2026-088');

    const afterHours = evaluatePolicies(defaultPolicies(), {
      subject: { ...director },
      resource_type: 'document',
      resource: { ...secretDoc, type: secretDoc.doc_type },
      action: 'approve',
      env: { hour: 22, network: 'intranet', mfa_verified: true },
    });
    expect(afterHours.allowed).toBe(false);
    expect(afterHours.matched_policy_code).toBe('deny-approve-after-hours');

    const noMfa = evaluatePolicies(defaultPolicies(), {
      subject: { ...director },
      resource_type: 'document',
      resource: { ...secretDoc, type: secretDoc.doc_type },
      action: 'read',
      env: { hour: 11, network: 'intranet', mfa_verified: false },
    });
    expect(noMfa.allowed).toBe(false);
    expect(noMfa.matched_policy_code).toBe('deny-secret-without-mfa');
  });

  it('allows intern to update own draft document via owner_id == subject.id', () => {
    const intern = findUser('intern');
    const draft = findDoc('实习生起草');

    const d = evaluatePolicies(defaultPolicies(), {
      subject: { ...intern },
      resource_type: 'document',
      resource: { ...draft, type: draft.doc_type },
      action: 'update',
      env: { hour: 15, network: 'intranet', mfa_verified: false },
    });
    expect(d.allowed).toBe(true);
    expect(d.matched_policy_code).toBe('allow-owner-draft-manage');
  });

  it('runs end-to-end Mock API login, row-level filtering, and 403 PEP enforcement', async () => {
    const loginRes = await handleMockRequest<{ credential: { access_token: string } }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ tenant_code: 'default', username: 'east_fin_jr', password: 'demo123' }),
      },
      new Headers(),
    );

    const authHeaders = new Headers({
      Authorization: `Bearer ${loginRes.credential.access_token}`,
      'X-ABAC-Env-Hour': '10',
      'X-ABAC-Env-Network': 'intranet',
    });

    // Row-level filtering should exclude south sales & secret docs
    const listRes = await handleMockRequest<{ items: Array<{ id: number; region: string }> }>(
      '/api/documents',
      { method: 'GET' },
      authHeaders,
    );
    expect(listRes.items.some((d) => d.region === 'south')).toBe(false);
    expect(listRes.items.length).toBeGreaterThan(0);

    // Attempting to approve big doc (#2, ¥38,000) should throw 403 with Decision trace
    await expect(
      handleMockRequest('/api/documents/2/approve', { method: 'POST' }, authHeaders),
    ).rejects.toThrow(MockHttpError);
  });
});
