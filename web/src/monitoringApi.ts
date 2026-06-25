
import { API_ORIGIN } from './api';

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_ORIGIN}${path}`, { cache: 'no-store', ...options });
  const text = await response.text();
  const payload = text ? JSON.parse(text) : {};
  if (!response.ok) throw new Error(payload?.error || `HTTP ${response.status}`);
  return payload;
}
function headers(token?: string | null, adminToken?: string | null): HeadersInit {
  const h: Record<string, string> = { 'content-type': 'application/json' };
  if (token) h.authorization = `Bearer ${token}`;
  if (adminToken) h['x-admin-session-token'] = adminToken;
  return h;
}
export function getMonitoringMe(token: string) { return request<any>('/api/v1/monitoring/me', { headers: headers(token) }); }
export function getMonitoringFlight(token: string, sessionId: string) { return request<any>(`/api/v1/monitoring/flights/${encodeURIComponent(sessionId)}`, { headers: headers(token) }); }
export function deleteMonitoringFlight(token: string, sessionId: string) { return request<any>(`/api/v1/monitoring/flights/${encodeURIComponent(sessionId)}`, { method: 'DELETE', headers: headers(token) }); }
export function getMonitoringAdminFlight(adminToken: string, sessionId: string) { return request<any>(`/api/v1/monitoring/admin/flights/${encodeURIComponent(sessionId)}`, { headers: headers(null, adminToken) }); }
export function adminDeleteMonitoringFlight(adminToken: string, sessionId: string) { return request<any>(`/api/v1/monitoring/admin/flights/${encodeURIComponent(sessionId)}`, { method: 'DELETE', headers: headers(null, adminToken) }); }
export function adminReviewMonitoringFlight(adminToken: string, sessionId: string, input: { outcome?: string; adjustedScore?: number; adjustedFlightSeconds?: number; note?: string; noCredit?: boolean }) {
  return request<any>(`/api/v1/monitoring/admin/flights/${encodeURIComponent(sessionId)}/review`, { method: 'POST', headers: headers(null, adminToken), body: JSON.stringify(input) });
}
export function reportMonitoringAbnormal(token: string, sessionId: string, input: { category: string; reason: string }) {
  return request<any>(`/api/v1/monitoring/flights/${encodeURIComponent(sessionId)}/reports`, { method: 'POST', headers: headers(token), body: JSON.stringify(input) });
}
export function jumpseatMe(token: string, icao: string) { return request<any>('/api/v1/monitoring/me/jumpseat', { method: 'POST', headers: headers(token), body: JSON.stringify({ icao }) }); }
export function getMonitoringAdmin(adminToken: string) { return request<any>('/api/v1/monitoring/admin/overview', { headers: headers(null, adminToken) }); }
export function updateMonitoringUser(adminToken: string, userId: string, input: any) { return request<any>(`/api/v1/monitoring/admin/users/${encodeURIComponent(userId)}`, { method: 'PUT', headers: headers(null, adminToken), body: JSON.stringify(input) }); }
export function jumpseatAircraft(adminToken: string, registration: string, icao: string) { return request<any>(`/api/v1/monitoring/admin/aircraft/${encodeURIComponent(registration)}/jumpseat`, { method: 'POST', headers: headers(null, adminToken), body: JSON.stringify({ icao }) }); }
