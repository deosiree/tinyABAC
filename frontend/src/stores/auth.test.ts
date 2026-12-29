import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as authApi from '../api/auth';
import * as client from '../api/client';
import { mockAdminCapabilities, mockAdminUser } from '../mocks/fixtures';
import { useAuthStore } from './auth';

vi.mock('../api/auth', () => ({
  loginApi: vi.fn(),
  logoutApi: vi.fn(),
  fetchMeApi: vi.fn(),
}));

vi.mock('../api/client', () => ({
  setAccessToken: vi.fn(),
  isMockModeEnabled: vi.fn(() => false),
  setMockModeEnabled: vi.fn(),
  getEnvOverride: vi.fn(() => ({ enabled: false, hour: 10, network: 'intranet', mfa_verified: true })),
  setEnvOverride: vi.fn(),
}));

describe('useAuthStore (ABAC)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({ user: null, capabilities: [], env: null, ready: false });
  });

  it('stores user attributes, capabilities, env and token on jwt login', async () => {
    const mockEnv = {
      hour: 10,
      weekday: 2,
      is_workday: true,
      ip: '127.0.0.1',
      network: 'intranet' as const,
      mfa_verified: true,
      time: '2026-12-29T10:00:00Z',
    };
    vi.mocked(authApi.loginApi).mockResolvedValue({
      credential: { auth_mode: 'jwt', access_token: 'tok_abac', expires_in: 7200 },
      user: mockAdminUser,
      capabilities: mockAdminCapabilities,
      env: mockEnv,
    });

    await useAuthStore.getState().login('default', 'admin', 'admin123');

    expect(client.setAccessToken).toHaveBeenCalledWith('tok_abac');
    const state = useAuthStore.getState();
    expect(state.user?.username).toBe('admin');
    expect(state.user?.region).toBe('all');
    expect(state.capabilities).toContain('policy:manage');
    expect(state.env?.network).toBe('intranet');
    expect(state.ready).toBe(true);
  });

  it('clears state and token on logout', async () => {
    useAuthStore.setState({
      user: mockAdminUser,
      capabilities: mockAdminCapabilities,
      ready: true,
    });
    vi.mocked(authApi.logoutApi).mockResolvedValue(null);

    await useAuthStore.getState().logout();

    expect(client.setAccessToken).toHaveBeenCalledWith(null);
    const state = useAuthStore.getState();
    expect(state.user).toBeNull();
    expect(state.capabilities).toEqual([]);
    expect(state.env).toBeNull();
  });
});
