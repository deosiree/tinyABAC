import type { Decision } from './abac';
import { handleMockRequest, MockHttpError } from '../mocks/mockServer';

const TOKEN_KEY = 'tinyabac_access_token';
const MOCK_MODE_KEY = 'tinyabac_mock_mode';
const ENV_OVERRIDE_KEY = 'tinyabac_env_override';

export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
}

export interface EnvOverride {
  enabled: boolean;
  hour: number;
  network: 'intranet' | 'external';
  mfa_verified: boolean;
}

export class ApiError extends Error {
  status: number;
  decision?: Decision;

  constructor(status: number, message: string, decision?: Decision) {
    super(message);
    this.status = status;
    this.decision = decision;
  }
}

export function getAccessToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAccessToken(token: string | null) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function isMockModeEnabled(): boolean {
  const stored = localStorage.getItem(MOCK_MODE_KEY);
  if (stored === 'true') return true;
  if (stored === 'false') return false;
  return import.meta.env.VITE_ENABLE_MOCK === 'true';
}

export function setMockModeEnabled(enabled: boolean) {
  localStorage.setItem(MOCK_MODE_KEY, enabled ? 'true' : 'false');
}

export function getEnvOverride(): EnvOverride {
  try {
    const raw = localStorage.getItem(ENV_OVERRIDE_KEY);
    if (raw) {
      return JSON.parse(raw) as EnvOverride;
    }
  } catch {
    // ignore malformed localStorage
  }
  return { enabled: false, hour: 10, network: 'intranet', mfa_verified: true };
}

export function setEnvOverride(next: EnvOverride) {
  localStorage.setItem(ENV_OVERRIDE_KEY, JSON.stringify(next));
}

export async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }

  // JWT 模式下自动附带 Bearer Token；Cookie-Session 模式下依赖下方 credentials: 'include'
  const token = getAccessToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  // 若开启前端环境上下文模拟，透传 X-ABAC-Env-* 请求头给后端 PIP 或 Mock 引擎
  const envOverride = getEnvOverride();
  if (envOverride.enabled) {
    headers.set('X-ABAC-Env-Hour', String(envOverride.hour));
    headers.set('X-ABAC-Env-Network', envOverride.network);
    headers.set('X-ABAC-Env-MFA', String(envOverride.mfa_verified));
  }

  if (isMockModeEnabled()) {
    try {
      return await handleMockRequest<T>(url, init, headers);
    } catch (err) {
      if (err instanceof MockHttpError) {
        if (err.status === 401) {
          setAccessToken(null);
        }
        throw new ApiError(err.status, err.message, err.decision);
      }
      throw err;
    }
  }

  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });

  const payload = (await res.json()) as ApiResponse<T>;
  if (!res.ok || payload.code !== 0) {
    if (res.status === 401) {
      setAccessToken(null);
    }
    const decision =
      payload.data && typeof payload.data === 'object' && 'decision' in payload.data
        ? (payload.data as { decision?: Decision }).decision
        : undefined;
    throw new ApiError(res.status, payload.message || `HTTP ${res.status}`, decision);
  }
  return payload.data;
}
