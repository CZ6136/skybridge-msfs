import type {
  ActiveFlight,
  AircraftModelRecord,
  AuthConfig,
  AuthSession,
  CoreSummary,
  CoreUser,
  DispatchBriefing,
  DispatchRecord,
  FlightScheduleRecord,
  FleetAircraftRecord,
  HealthPayload,
  InvitationCode,
  MembershipApplication,
  RouteRecord,
  SimbriefSummary
} from './types';

export const API_ORIGIN = import.meta.env.VITE_API_ORIGIN || (import.meta.env.DEV ? 'http://localhost:8787' : '');
const API_BASE = import.meta.env.VITE_API_BASE_URL || API_ORIGIN;

function readableHttpError(status: number, rawText: string): string {
  if (status >= 500) return `服务器内部错误（HTTP ${status}）。`;
  let message = rawText;
  try {
    const parsed = JSON.parse(rawText) as { error?: string; message?: string };
    message = parsed.message || parsed.error || rawText;
  } catch {
    message = rawText;
  }
  if (!message || message.length > 160 || message.includes('\n') || message.includes('Invalid `')) {
    return `请求失败（HTTP ${status}）。`;
  }
  return message;
}

async function jsonRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${url}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(init?.headers || {})
    }
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(readableHttpError(response.status, text));
  }

  return response.json() as Promise<T>;
}

function authHeaders(token?: string | null, adminToken?: string | null): Record<string, string> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (adminToken) headers['x-admin-session-token'] = adminToken;
  return headers;
}

export function qqLoginUrl(returnTo = 'home'): string {
  return `${API_BASE}/api/v1/auth/qq/login?returnTo=${encodeURIComponent(returnTo)}`;
}

export function getAuthConfig(): Promise<AuthConfig> {
  return jsonRequest<AuthConfig>('/api/v1/auth/config');
}

export function devQqLogin(input: { openId: string; nickname?: string; qqNumber?: string; avatarUrl?: string }): Promise<{ ok: boolean; token: string; user: CoreUser; registered: boolean }> {
  return jsonRequest('/api/v1/auth/qq/dev-login', { method: 'POST', body: JSON.stringify(input) });
}

export function devQqRegister(input: { openId: string; nickname?: string; invitationCode: string; displayName?: string; callsign?: string; qqNumber?: string; email?: string; department?: string; avatarUrl?: string }): Promise<{ ok: boolean; token: string; user: CoreUser; registered: boolean }> {
  return jsonRequest('/api/v1/auth/qq/dev-register', { method: 'POST', body: JSON.stringify(input) });
}

export function getMe(token: string): Promise<{ ok: boolean; session: AuthSession; user: CoreUser }> {
  return jsonRequest('/api/v1/auth/me', { headers: authHeaders(token) });
}

export function logout(token: string): Promise<{ ok: boolean }> {
  return jsonRequest('/api/v1/auth/logout', { method: 'POST', headers: authHeaders(token) });
}

export function adminLogin(input: { username: string; password: string }, userToken: string): Promise<{ ok: boolean; token: string; user: CoreUser; boundAdminIdentity?: boolean }> {
  return jsonRequest('/api/v1/admin/auth/login', { method: 'POST', headers: authHeaders(userToken), body: JSON.stringify(input) });
}

export function getAdminMe(adminToken: string): Promise<{ ok: boolean; session: AuthSession; user: CoreUser }> {
  return jsonRequest('/api/v1/admin/auth/me', { headers: authHeaders(null, adminToken) });
}

export function submitMembershipApplication(token: string, input: { invitationCode: string; displayName?: string; callsign?: string; qqNumber?: string; department?: string; applicantNote?: string }): Promise<{ ok: boolean; application: MembershipApplication }> {
  return jsonRequest('/api/v1/membership/applications', { method: 'POST', headers: authHeaders(token), body: JSON.stringify(input) });
}

export function getApplications(adminToken: string, status = 'PENDING'): Promise<{ applications: MembershipApplication[] }> {
  return jsonRequest(`/api/v1/admin/membership/applications?status=${encodeURIComponent(status)}`, { headers: authHeaders(null, adminToken) });
}

export function approveApplication(adminToken: string, id: string, reviewerNote = ''): Promise<{ ok: boolean; application: MembershipApplication; user: CoreUser }> {
  return jsonRequest(`/api/v1/admin/membership/applications/${encodeURIComponent(id)}/approve`, { method: 'POST', headers: authHeaders(null, adminToken), body: JSON.stringify({ reviewerNote }) });
}

export function rejectApplication(adminToken: string, id: string, reviewerNote = ''): Promise<{ ok: boolean; application: MembershipApplication }> {
  return jsonRequest(`/api/v1/admin/membership/applications/${encodeURIComponent(id)}/reject`, { method: 'POST', headers: authHeaders(null, adminToken), body: JSON.stringify({ reviewerNote }) });
}

export function getInvitationCodes(adminToken: string): Promise<{ invitationCodes: InvitationCode[] }> {
  return jsonRequest('/api/v1/admin/invitation-codes', { headers: authHeaders(null, adminToken) });
}

export function createInvitationCode(adminToken: string, input: Partial<InvitationCode>): Promise<{ ok: boolean; invitationCode: InvitationCode }> {
  return jsonRequest('/api/v1/admin/invitation-codes', { method: 'POST', headers: authHeaders(null, adminToken), body: JSON.stringify(input) });
}

export function updateMyProfile(token: string, input: Partial<CoreUser> & { displayName?: string; avatarUrl?: string; qqNumber?: string; department?: string; bio?: string }): Promise<{ ok: boolean; user: CoreUser }> {
  return jsonRequest('/api/v1/users/me', { method: 'PUT', headers: authHeaders(token), body: JSON.stringify(input) });
}

export function adminUpdateUser(adminToken: string, userId: string, input: Partial<CoreUser> & { displayName?: string; qqNumber?: string; department?: string; bio?: string; rankCode?: string; rankName?: string }): Promise<{ ok: boolean; user: CoreUser }> {
  return jsonRequest(`/api/v1/admin/users/${encodeURIComponent(userId)}`, { method: 'PUT', headers: authHeaders(null, adminToken), body: JSON.stringify(input) });
}

export function adminDeleteUser(adminToken: string, userId: string): Promise<{ ok: boolean; deleted: boolean; user: CoreUser }> {
  return jsonRequest(`/api/v1/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE', headers: authHeaders(null, adminToken) });
}

export function getHealth(): Promise<HealthPayload> {
  return jsonRequest<HealthPayload>('/api/v1/health');
}

export function getActiveFlights(): Promise<{ flights: ActiveFlight[] }> {
  return jsonRequest<{ flights: ActiveFlight[] }>('/api/v1/flights/active');
}

export function getDispatches(): Promise<{ dispatches: DispatchRecord[] }> {
  return jsonRequest<{ dispatches: DispatchRecord[] }>('/api/v1/dispatches');
}

export function getFlightSchedules(options: { view?: string; date?: string } = {}): Promise<{ schedules: FlightScheduleRecord[] }> {
  const params = new URLSearchParams();
  if (options.view) params.set('view', options.view);
  if (options.date) params.set('date', options.date);
  const suffix = params.toString() ? `?${params.toString()}` : '';
  return jsonRequest<{ schedules: FlightScheduleRecord[] }>(`/api/v1/flight-schedules${suffix}`);
}

export function createSchedule(input: Record<string, unknown>, adminToken: string): Promise<{ ok: boolean; schedule: FlightScheduleRecord; dispatch: DispatchRecord; schedules?: FlightScheduleRecord[]; dispatches?: DispatchRecord[] }> {
  return jsonRequest('/api/v1/admin/flight-schedules', {
    method: 'POST',
    headers: authHeaders(null, adminToken),
    body: JSON.stringify(input)
  });
}

export function claimSchedule(id: string, token: string, occurrence: { occurrenceKey?: string; plannedDepartureAt?: string | null; plannedArrivalAt?: string | null; aircraftType?: string | null; registration?: string | null } = {}): Promise<{ ok: boolean; dispatch: DispatchRecord; assignedAircraftRegistration?: string | null; message?: string }> {
  return jsonRequest(`/api/v1/monitoring/flight-schedules/${encodeURIComponent(id)}/select`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(occurrence)
  });
}

export function requestAircraftPositioning(id: string, token: string, occurrence: { occurrenceKey?: string; plannedDepartureAt?: string | null; plannedArrivalAt?: string | null; aircraftType?: string | null; registration?: string | null } = {}): Promise<{ ok: boolean; dispatch: DispatchRecord; assignedAircraftRegistration?: string | null; message?: string }> {
  return jsonRequest(`/api/v1/monitoring/flight-schedules/${encodeURIComponent(id)}/request-positioning`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(occurrence)
  });
}




export function requestAutoDispatch(token: string, input: { flightNumber?: string; dep: string; arr: string; aircraftType: string; plannedDepartureAt: string; plannedArrivalAt?: string; routeText?: string; remarks?: string; aircraftRegistration?: string }): Promise<{ ok: boolean; dispatch: DispatchRecord; assignedAircraftRegistration?: string | null; positioned?: boolean; message?: string }> {
  return jsonRequest('/api/v1/monitoring/dispatches/auto-request', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(input)
  });
}

export function getMonitoringClientDispatches(token: string): Promise<{ ok: boolean; dispatches: DispatchRecord[]; profile?: unknown; location?: unknown }> {
  return jsonRequest('/api/v1/monitoring/client/dispatches', {
    headers: authHeaders(token)
  });
}

export function getMonitorLaunchInfo(token: string, dispatchId: string): Promise<{ ok: boolean; launchInfo: any; dispatch: DispatchRecord; assignedAircraft?: { registration?: string; aircraftType?: string; location?: string } }> {
  return jsonRequest(`/api/v1/monitoring/client/launch-info/${encodeURIComponent(dispatchId)}`, {
    headers: authHeaders(token)
  });
}

export function getMonitorLaunchInfos(token: string): Promise<{ ok: boolean; dispatches: DispatchRecord[] }> {
  return jsonRequest('/api/v1/monitoring/client/launch-infos', {
    headers: authHeaders(token)
  });
}


export function adminCancelSchedule(adminToken: string, id: string, reason = '管理员手动取消排班'): Promise<{ ok: boolean; cancelled: boolean; schedule: FlightScheduleRecord }> {
  return jsonRequest(`/api/v1/admin/flight-schedules/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    headers: authHeaders(null, adminToken),
    body: JSON.stringify({ reason })
  });
}




export function adminUpdateScheduleRoute(adminToken: string, id: string, routeText: string): Promise<{ ok: boolean; updated: boolean; schedule: FlightScheduleRecord }> {
  return jsonRequest(`/api/v1/admin/flight-schedules/${encodeURIComponent(id)}/route`, {
    method: 'POST',
    headers: authHeaders(null, adminToken),
    body: JSON.stringify({ routeText })
  });
}

export function adminDeleteSchedule(adminToken: string, id: string): Promise<{ ok: boolean; deleted: boolean; scheduleId: string; flightNumber?: string }> {
  return jsonRequest(`/api/v1/admin/flight-schedules/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(null, adminToken)
  });
}

export function createDispatch(input: Partial<DispatchRecord>, adminToken?: string | null): Promise<{ ok: boolean; dispatch: DispatchRecord }> {
  const url = adminToken ? '/api/v1/admin/dispatches' : '/api/v1/dispatches/manual';
  return jsonRequest<{ ok: boolean; dispatch: DispatchRecord }>(url, {
    method: 'POST',
    headers: authHeaders(null, adminToken),
    body: JSON.stringify(input)
  });
}

export function selectDispatch(id: string, token: string): Promise<{ ok: boolean; dispatch: DispatchRecord }> {
  return jsonRequest(`/api/v1/dispatches/${encodeURIComponent(id)}/select`, { method: 'POST', headers: authHeaders(token) });
}

export function getDispatchPackage(id: string, token?: string | null, adminToken?: string | null): Promise<{ ok: boolean; dispatch: DispatchRecord & { briefing?: DispatchBriefing | null } }> {
  return jsonRequest(`/api/v1/dispatches/${encodeURIComponent(id)}/package`, { headers: authHeaders(token, adminToken) });
}

export function refreshDispatchBriefing(id: string, token?: string | null, adminToken?: string | null): Promise<{ ok: boolean; dispatch: DispatchRecord }> {
  return jsonRequest(`/api/v1/dispatches/${encodeURIComponent(id)}/briefing/refresh`, { method: 'POST', headers: authHeaders(token, adminToken), body: JSON.stringify({}) });
}

export function importSimbriefToDispatch(id: string, input: { username?: string; userid?: string }, token?: string | null, adminToken?: string | null): Promise<{ ok: boolean; dispatch: DispatchRecord }> {
  return jsonRequest(`/api/v1/dispatches/${encodeURIComponent(id)}/simbrief/import`, { method: 'POST', headers: authHeaders(token, adminToken), body: JSON.stringify(input) });
}

export function updateDispatchRoute(id: string, routeText: string, token?: string | null, adminToken?: string | null): Promise<{ ok: boolean; dispatch: DispatchRecord }> {
  return jsonRequest(`/api/v1/dispatches/${encodeURIComponent(id)}/route`, { method: 'POST', headers: authHeaders(token, adminToken), body: JSON.stringify({ routeText }) });
}

export function cancelDispatchSelection(id: string, token?: string | null, adminToken?: string | null): Promise<{ ok: boolean; dispatch: DispatchRecord }> {
  return jsonRequest(`/api/v1/dispatches/${encodeURIComponent(id)}/cancel-selection`, { method: 'POST', headers: authHeaders(token, adminToken), body: JSON.stringify({}) });
}


export function adminDeleteDispatch(adminToken: string, id: string): Promise<{ ok: boolean; deleted: boolean; dispatch: DispatchRecord }> {
  return jsonRequest(`/api/v1/admin/dispatches/${encodeURIComponent(id)}`, { method: 'DELETE', headers: authHeaders(null, adminToken) });
}

export function getLatestSimbrief(query: { username?: string; userid?: string }): Promise<{ ok: boolean; summary: SimbriefSummary; raw: unknown }> {
  const params = new URLSearchParams();
  if (query.username) params.set('username', query.username);
  if (query.userid) params.set('userid', query.userid);
  return jsonRequest<{ ok: boolean; summary: SimbriefSummary; raw: unknown }>(`/api/v1/simbrief/latest?${params.toString()}`);
}

export function cancelFlight(id: string, reason = 'manual-web-cancel'): Promise<{ ok: boolean; cancelled: ActiveFlight[]; reason: string }> {
  return jsonRequest<{ ok: boolean; cancelled: ActiveFlight[]; reason: string }>(`/api/v1/flights/${encodeURIComponent(id)}?reason=${encodeURIComponent(reason)}`, {
    method: 'DELETE'
  });
}

export function getCoreStatus(): Promise<CoreSummary> {
  return jsonRequest<CoreSummary>('/api/v1/core/status');
}

export function getUsers(): Promise<{ users: CoreUser[] }> {
  return jsonRequest<{ users: CoreUser[] }>('/api/v1/users');
}

export function createUser(input: Partial<CoreUser> & { displayName: string; qqNumber?: string; department?: string }): Promise<{ ok: boolean; user: CoreUser }> {
  return jsonRequest<{ ok: boolean; user: CoreUser }>('/api/v1/users', { method: 'POST', body: JSON.stringify(input) });
}

export function getAircraftModels(): Promise<{ aircraftModels: AircraftModelRecord[] }> {
  return jsonRequest<{ aircraftModels: AircraftModelRecord[] }>('/api/v1/aircraft-models');
}

export interface CreateAircraftModelRequest extends Partial<Omit<AircraftModelRecord, 'msfsAliases' | 'msfsTitlePatterns'>> {
  msfsAliases?: string[] | string | null;
  msfsTitlePatterns?: string[] | string | null;
}

export function createAircraftModel(input: CreateAircraftModelRequest, adminToken?: string | null): Promise<{ ok: boolean; aircraftModel: AircraftModelRecord }> {
  const url = adminToken ? '/api/v1/admin/aircraft-models' : '/api/v1/aircraft-models';
  return jsonRequest<{ ok: boolean; aircraftModel: AircraftModelRecord }>(url, { method: 'POST', headers: authHeaders(null, adminToken), body: JSON.stringify(input) });
}

export function adminUpdateAircraftModel(adminToken: string, id: string, input: CreateAircraftModelRequest & { allowed?: boolean }): Promise<{ ok: boolean; aircraftModel: AircraftModelRecord }> {
  return jsonRequest<{ ok: boolean; aircraftModel: AircraftModelRecord }>(`/api/v1/admin/aircraft-models/${encodeURIComponent(id)}`, { method: 'PUT', headers: authHeaders(null, adminToken), body: JSON.stringify(input) });
}

export function getRoutes(): Promise<{ routes: RouteRecord[] }> {
  return jsonRequest<{ routes: RouteRecord[] }>('/api/v1/routes');
}

export function createRoute(input: Partial<RouteRecord>): Promise<{ ok: boolean; route: RouteRecord }> {
  return jsonRequest<{ ok: boolean; route: RouteRecord }>('/api/v1/routes', { method: 'POST', body: JSON.stringify(input) });
}

export function getFleetAircraft(): Promise<{ fleetAircraft: FleetAircraftRecord[] }> {
  return jsonRequest<{ fleetAircraft: FleetAircraftRecord[] }>('/api/v1/fleet');
}

export function createFleetAircraft(input: { registration: string; aircraftModelCode: string; remarks?: string }, adminToken?: string | null): Promise<{ ok: boolean; fleetAircraft: FleetAircraftRecord }> {
  const url = adminToken ? '/api/v1/admin/fleet' : '/api/v1/fleet';
  return jsonRequest<{ ok: boolean; fleetAircraft: FleetAircraftRecord }>(url, { method: 'POST', headers: authHeaders(null, adminToken), body: JSON.stringify(input) });
}

export function adminUpdateFleetAircraft(adminToken: string, id: string, input: { registration?: string; aircraftModelCode?: string; status?: string; remarks?: string | null }): Promise<{ ok: boolean; fleetAircraft: FleetAircraftRecord }> {
  return jsonRequest<{ ok: boolean; fleetAircraft: FleetAircraftRecord }>(`/api/v1/admin/fleet/${encodeURIComponent(id)}`, { method: 'PUT', headers: authHeaders(null, adminToken), body: JSON.stringify(input) });
}

export function adminDeleteFleetAircraft(adminToken: string, id: string): Promise<{ ok: boolean; deleted: boolean; fleetAircraft: FleetAircraftRecord }> {
  return jsonRequest(`/api/v1/admin/fleet/${encodeURIComponent(id)}`, { method: 'DELETE', headers: authHeaders(null, adminToken) });
}

export function adminDeleteAircraftModel(adminToken: string, id: string): Promise<{ ok: boolean; deleted: boolean; aircraftModel: AircraftModelRecord }> {
  return jsonRequest(`/api/v1/admin/aircraft-models/${encodeURIComponent(id)}`, { method: 'DELETE', headers: authHeaders(null, adminToken) });
}
