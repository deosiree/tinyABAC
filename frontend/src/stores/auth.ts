import { create } from 'zustand';
import type { EnvContext, UserProfile } from '../api/abac';
import { fetchMeApi, loginApi, logoutApi } from '../api/auth';
import {
  getEnvOverride,
  isMockModeEnabled,
  setAccessToken,
  setEnvOverride,
  setMockModeEnabled,
  type EnvOverride,
} from '../api/client';

interface AuthState {
  user: UserProfile | null;
  capabilities: string[];
  env: EnvContext | null;
  ready: boolean;
  mockMode: boolean;
  envOverride: EnvOverride;
  bootstrap: () => Promise<void>;
  refreshMe: () => Promise<void>;
  login: (tenantCode: string, username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  toggleMockMode: (enabled: boolean) => void;
  updateEnvOverride: (next: EnvOverride) => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  capabilities: [],
  env: null,
  ready: false,
  mockMode: isMockModeEnabled(),
  envOverride: getEnvOverride(),

  bootstrap: async () => {
    try {
      const me = await fetchMeApi();
      set({ user: me.user, capabilities: me.capabilities, env: me.env, ready: true });
    } catch {
      set({ user: null, capabilities: [], env: null, ready: true });
    }
  },

  refreshMe: async () => {
    try {
      const me = await fetchMeApi();
      set({ user: me.user, capabilities: me.capabilities, env: me.env });
    } catch {
      // keep existing state if transient
    }
  },

  login: async (tenantCode, username, password) => {
    const res = await loginApi({ tenant_code: tenantCode, username, password });
    if (res.credential.auth_mode === 'jwt' && res.credential.access_token) {
      setAccessToken(res.credential.access_token);
    } else {
      setAccessToken(null);
    }
    set({
      user: res.user,
      capabilities: res.capabilities,
      env: res.env,
      ready: true,
    });
  },

  logout: async () => {
    try {
      await logoutApi();
    } finally {
      setAccessToken(null);
      set({ user: null, capabilities: [], env: null });
    }
  },

  toggleMockMode: (enabled) => {
    setMockModeEnabled(enabled);
    setAccessToken(null);
    set({ mockMode: enabled, user: null, capabilities: [], env: null });
  },

  updateEnvOverride: async (next) => {
    setEnvOverride(next);
    set({ envOverride: next });
    if (get().user) {
      await get().refreshMe();
    }
  },
}));
