const API = '/api';

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    credentials: 'same-origin',
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  const data: { error?: string } = await response.json().catch(() => ({} as { error?: string }));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data as T;
}

export const api = {
  status: () => request<{ initialized: boolean; authenticated: boolean; user?: { id: string; email: string } }>('/status'),
  setup: (email: string, password: string, setupToken: string) => request<{ success: boolean }>('/setup', { method: 'POST', body: JSON.stringify({ email, password, setupToken }) }),
  login: (email: string, password: string) => request<{ user: { id: string; email: string } }>('/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  logout: () => request<{ success: boolean }>('/logout', { method: 'POST', body: '{}' }),
  overview: () => request<any>('/overview'),
  campaigns: () => request<{ campaigns: any[] }>('/campaigns'),
  campaign: (id: string) => request<{ campaign: any; recipients: any[] }>(`/campaigns/${id}`),
  createCampaign: (payload: unknown) => request<{ campaignId: string; total: number }>('/campaigns', { method: 'POST', body: JSON.stringify(payload) }),
  settings: () => request<{ settings: any }>('/settings'),
  saveSettings: (payload: unknown) => request<{ success: boolean }>('/settings', { method: 'PUT', body: JSON.stringify(payload) }),
  testSmtp: () => request<{ success: boolean; message: string }>('/settings/test', { method: 'POST', body: '{}' }),
};
