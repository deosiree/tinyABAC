import type { EnvContext, UserProfile } from './abac';
import { request } from './client';

export interface LoginResult {
  credential: {
    auth_mode: 'jwt' | 'session';
    access_token?: string;
    expires_in: number;
  };
  user: UserProfile;
  capabilities: string[];
  env: EnvContext;
}

export interface MeResult {
  user: UserProfile;
  capabilities: string[];
  env: EnvContext;
}

export function loginApi(body: { tenant_code: string; username: string; password: string }) {
  return request<LoginResult>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function logoutApi() {
  return request<null>('/api/auth/logout', { method: 'POST' });
}

export function fetchMeApi() {
  return request<MeResult>('/api/me');
}
