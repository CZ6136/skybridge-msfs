import { registerMonitorLaunchInfoRoutes } from './monitorLaunchInfoRoutes.js';
import { mountStrictPendingReviewGate } from './strictPendingReviewGate.js';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { inferPhase, mergeActiveFlight, normalizeTelemetry, publicFlight } from './acars.js';
import { loadConfig } from './config.js';
import { createCoreDataService } from './coreData.js';
import type { SessionMetaInput } from './coreData.js';
import { fetchLatestSimbrief } from './simbrief.js';
import { JsonDatabase } from './storage.js';
import type { ActiveFlight, DispatchRecord } from './types.js';
import { registerMonitoringProgramRoutes } from './monitoringProgram.js';
import { mountOfficialQqReviewAuth } from './qqOfficialReviewAuth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const config = loadConfig();
const coreDb = await createCoreDataService(config);
const app = express();

// Pending-review users may finish QQ login, but cannot access platform data before admin approval.
mountStrictPendingReviewGate(app);
const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: { origin: config.corsOrigin }
});
const db = new JsonDatabase(config.dataFile);
db.load();

const activeFlights = new Map<string, ActiveFlight>();
for (const snapshot of db.listActiveFlightSnapshots()) {
  activeFlights.set(snapshot.id, snapshot);
}

const MONITORING_PROGRAM_DB_PATH = path.resolve(__dirname, '..', 'data', 'monitoring-program-db.json');
function readMonitoringProgramSnapshot(): any {
  try {
    return JSON.parse(fs.readFileSync(MONITORING_PROGRAM_DB_PATH, 'utf8'));
  } catch {
    return { aircraftLocations: {}, dispatchAircraftAssignments: {} };
  }
}
const ACTIVE_AIRCRAFT_BINDING_DISPATCH_STATUSES = new Set(['BOOKED', 'DISPATCHED', 'ENROUTE']);

function dispatchBindingKeys(dispatch: any): string[] {
  return Array.from(new Set([
    dispatch?.dbId,
    dispatch?.id,
    dispatch?.legacyId,
    dispatch?.dispatchId,
    dispatch?.callsign,
    dispatch?.flightNumber
  ].map(value => flightKey(value)).filter(Boolean)));
}

function activeDispatchBindingKeys(dispatches: any[]): Set<string> {
  const keys = new Set<string>();
  for (const dispatch of dispatches || []) {
    const status = flightKey(dispatch?.status || '');
    if (!ACTIVE_AIRCRAFT_BINDING_DISPATCH_STATUSES.has(status)) continue;
    for (const key of dispatchBindingKeys(dispatch)) keys.add(key);
  }
  return keys;
}

function enrichFleetAircraftWithMonitoring(fleet: any[], dispatches: any[] = []): any[] {
  const snapshot = readMonitoringProgramSnapshot();
  const locations = snapshot.aircraftLocations || {};
  const sessions = snapshot.sessions || {};
  const uploadStates = snapshot.dispatchUploadStates || {};
  const activeDispatchKeys = activeDispatchBindingKeys(dispatches);
  const assignments = (Object.values(snapshot.dispatchAircraftAssignments || {}) as any[])
    .filter((item: any) => {
      const dispatchId = flightKey(item?.dispatchId || item?.dispatchKey || '');
      return Boolean(dispatchId && activeDispatchKeys.has(dispatchId) && !uploadStates[dispatchId]?.uploadedAt);
    });
  return fleet.map((aircraft: any) => {
    const registration = flightKey(aircraft.registration || aircraft.tailNumber || aircraft.id);
    const location = locations[registration] || null;
    const assignment = assignments.find((item: any) => flightKey(item?.registration) === registration) || null;
    const locationDispatch = flightKey(location?.assignedDispatchId || location?.reservedForDispatchId || location?.dispatchId || '');
    const assignmentDispatch = flightKey(assignment?.dispatchId || assignment?.dispatchKey || '');
    const boundDispatchId = flightKey(assignmentDispatch || (activeDispatchKeys.has(locationDispatch) ? locationDispatch : '') || '');
    const linkedSession = location?.sessionId ? sessions[String(location.sessionId)] : null;
    const sessionActive = linkedSession && !linkedSession.uploadCompletedAt && !['ENDED', 'COMPLETED', 'UPLOADED', 'CANCELLED', 'ABANDONED'].includes(flightKey(linkedSession.status || linkedSession.uploadState || ''));
    const uploadCompleted = Boolean(boundDispatchId && uploadStates[boundDispatchId]?.uploadedAt) || Boolean(linkedSession?.uploadCompletedAt || flightKey(linkedSession?.uploadState) === 'UPLOADED');
    const locationStatus = flightKey(location?.status || '');
    const isBound = !uploadCompleted && Boolean(boundDispatchId) && (locationStatus === 'IN_FLIGHT' || locationStatus === 'RESERVED' || Boolean(assignment));
    const isInFlightWithoutDispatch = !isBound && locationStatus === 'IN_FLIGHT' && Boolean(sessionActive);
    const status = isBound
      ? (locationStatus === 'IN_FLIGHT' ? 'IN_FLIGHT' : 'RESERVED')
      : (isInFlightWithoutDispatch ? 'IN_FLIGHT' : 'ON_GROUND');
    const locationLabelCandidate = String(location?.label || '');
    const safeLocationLabel = locationLabelCandidate === '正在值机' ? 'ZSNJ' : (locationLabelCandidate || 'ZSNJ');
    const label = isBound && status === 'RESERVED' ? '正在值机' : (location?.icao || safeLocationLabel);
    return {
      ...aircraft,
      locationIcao: isBound && status === 'RESERVED' ? null : (location?.icao || 'ZSNJ'),
      locationLabel: label,
      monitoringLocation: location ? { ...location, status, label, assignment } : { registration, icao: 'ZSNJ', status, label, source: 'default', assignment },
      boundDispatchId: isBound ? (boundDispatchId || null) : null,
      assignedDispatchId: isBound ? (boundDispatchId || null) : null,
      isDispatchBound: Boolean(isBound)
    };
  });
}

// 手动终止使用内存 tombstone：避免 fake/ACARS 客户端仍在上传时，刚删除的航班立刻又被重新创建。
// 阶段 1 还会尝试把 ACARS session 标记为 CANCELLED，JSON fallback 仍保持阶段 0 行为。
const cancelledFlightIds = new Set<string>();

function flightKey(value: string | undefined | null): string {
  return String(value || '').trim().toUpperCase();
}

function isTelemetryCancelled(sessionId: string, callsign: string): boolean {
  return cancelledFlightIds.has(flightKey(sessionId)) || cancelledFlightIds.has(flightKey(callsign));
}

function findFlightsForCancellation(id: string): ActiveFlight[] {
  const key = flightKey(id);
  return [...activeFlights.values()].filter(flight =>
    flightKey(flight.id) === key ||
    flightKey(flight.sessionId) === key ||
    flightKey(flight.callsign) === key
  );
}

function rememberCancelledFlight(inputId: string, flight?: ActiveFlight): void {
  const requestedKey = flightKey(inputId);
  if (requestedKey) cancelledFlightIds.add(requestedKey);

  if (!flight) return;
  const idKey = flightKey(flight.id);
  const sessionKey = flightKey(flight.sessionId);
  if (idKey) cancelledFlightIds.add(idKey);
  if (sessionKey) cancelledFlightIds.add(sessionKey);

  if (idKey && idKey === flightKey(flight.callsign)) {
    cancelledFlightIds.add(flightKey(flight.callsign));
  }
}

app.use(cors({ origin: config.corsOrigin }));
app.use(express.json({ limit: '50mb' }));

// QQ Connect official-review login: QQ login first, then administrator approval.
// Mounted after express.json so local test login/register can read JSON bodies.
mountOfficialQqReviewAuth(app, config);

const qqStateStore = new Map<string, { returnTo: string; createdAt: number }>();

function requestMeta(req: Request): SessionMetaInput {
  return {
    userAgent: req.header('user-agent') || undefined,
    ip: req.ip || req.socket.remoteAddress || undefined
  };
}

function tokenFromRequest(req: Request): string | null {
  const auth = req.header('authorization') || '';
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return req.header('x-session-token') || req.header('x-admin-session-token') || null;
}

function asyncRoute(handler: (req: Request, res: Response, next: NextFunction) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    handler(req, res, next).catch(next);
  };
}

async function requireUserSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = tokenFromRequest(req);
  if (!token) {
    res.status(401).json({ error: '请先登录。' });
    return;
  }
  const session = await coreDb.getSession(token, 'USER') as any;
  if (!session) {
    res.status(401).json({ error: '登录已过期，请重新登录。' });
    return;
  }
  (req as any).session = session;
  (req as any).user = session.user;
  next();
}

async function requireActiveUserSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  await requireUserSession(req, res, () => {
    const user = (req as any).user;
    if (user?.status !== 'ACTIVE') {
      res.status(403).json({ error: '账号仍未通过社区审核，暂不能执行该操作。' });
      return;
    }
    next();
  });
}

async function requireAdminSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = tokenFromRequest(req);
  if (!token) {
    res.status(401).json({ error: '请先完成管理员二次登录。' });
    return;
  }
  const session = await coreDb.getSession(token, 'ADMIN') as any;
  if (!session?.user?.isAdmin) {
    res.status(403).json({ error: '管理员登录无效或权限不足。' });
    return;
  }
  (req as any).adminSession = session;
  (req as any).adminUser = session.user;
  next();
}

async function getRequiredUser(req: Request, res: Response, active = false): Promise<any | null> {
  const token = tokenFromRequest(req);
  if (!token) {
    res.status(401).json({ error: '请先登录。' });
    return null;
  }
  const session = await coreDb.getSession(token, 'USER') as any;
  if (!session) {
    res.status(401).json({ error: '登录已过期，请重新登录。' });
    return null;
  }
  if (active && session.user?.status !== 'ACTIVE') {
    res.status(403).json({ error: '账号仍未通过社区审核，暂不能执行该操作。' });
    return null;
  }
  return session;
}

async function getRequiredAdmin(req: Request, res: Response): Promise<any | null> {
  const token = tokenFromRequest(req);
  if (!token) {
    res.status(401).json({ error: '请先完成管理员二次登录。' });
    return null;
  }
  const session = await coreDb.getSession(token, 'ADMIN') as any;
  if (!session?.user?.isAdmin) {
    res.status(403).json({ error: '管理员登录无效或权限不足。' });
    return null;
  }
  return session;
}

function authSuccessRedirect(token: string, targetHash = 'home'): string {
  const url = new URL(config.webOrigin);
  url.searchParams.set('auth_token', token);
  url.hash = targetHash;
  return url.toString();
}

function parseQqJsonp(text: string): any {
  const trimmed = text.trim();
  const match = trimmed.match(/^callback\((.*)\);?$/);
  const jsonText = match ? match[1] : trimmed;
  return JSON.parse(jsonText);
}

async function fetchQqAccessToken(code: string): Promise<string> {
  const params = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: config.qqConnectAppId,
    client_secret: config.qqConnectAppKey,
    code,
    redirect_uri: config.qqConnectRedirectUri,
    fmt: 'json'
  });
  const response = await fetch(`https://graph.qq.com/oauth2.0/token?${params.toString()}`);
  const text = await response.text();
  if (!response.ok) throw new Error(`QQ AccessToken 请求失败：${text}`);
  try {
    const json = JSON.parse(text);
    if (json.access_token) return String(json.access_token);
    throw new Error(json.error_description || json.error || text);
  } catch {
    const parsed = new URLSearchParams(text);
    const token = parsed.get('access_token');
    if (!token) throw new Error(`QQ AccessToken 响应无法解析：${text}`);
    return token;
  }
}

async function fetchQqOpenId(accessToken: string): Promise<string> {
  const response = await fetch(`https://graph.qq.com/oauth2.0/me?access_token=${encodeURIComponent(accessToken)}`);
  const text = await response.text();
  if (!response.ok) throw new Error(`QQ OpenID 请求失败：${text}`);
  const data = parseQqJsonp(text);
  if (!data.openid) throw new Error(`QQ OpenID 响应缺少 openid：${text}`);
  return String(data.openid);
}

async function fetchQqUserInfo(accessToken: string, openId: string): Promise<any> {
  const params = new URLSearchParams({
    access_token: accessToken,
    oauth_consumer_key: config.qqConnectAppId,
    openid: openId
  });
  const response = await fetch(`https://graph.qq.com/user/get_user_info?${params.toString()}`);
  const data = await response.json() as any;
  if (!response.ok || Number(data.ret || 0) !== 0) {
    throw new Error(`QQ 用户资料请求失败：${JSON.stringify(data)}`);
  }
  return data;
}

function requireAcarsKey(req: Request, res: Response, next: NextFunction): void {
  const headerKey = req.header('x-api-key');
  const auth = req.header('authorization') || '';
  const bearer = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7) : null;
  const provided = headerKey || bearer;

  if (!provided || provided !== config.acarsApiKey) {
    res.status(401).json({ error: 'Invalid or missing ACARS API key.' });
    return;
  }

  next();
}

function listPublicFlights(): ActiveFlight[] {
  return [...activeFlights.values()]
    .sort((a, b) => a.callsign.localeCompare(b.callsign))
    .map(publicFlight);
}

function cleanupInactiveFlights(): void {
  const now = Date.now();
  const ttlMs = config.inactiveFlightTtlSeconds * 1000;

  for (const [id, flight] of activeFlights) {
    const age = now - new Date(flight.updatedAt).getTime();
    if (age > ttlMs) {
      activeFlights.delete(id);
      db.removeActiveFlightSnapshot(id);
      io.emit('flight:remove', { id });
      void coreDb.markAcarsSessionEnded(flight.sessionId, 'ENDED').catch(error => {
        console.warn('Failed to mark ACARS session ended:', error);
      });
    }
  }
}

setInterval(cleanupInactiveFlights, 15_000).unref();

io.on('connection', async socket => {
  socket.emit('snapshot', {
    flights: listPublicFlights(),
    dispatches: db.listDispatches(),
    core: await coreDb.summary()
  });
});

app.get('/api/v1/health', async (_req, res) => {
  const core = await coreDb.summary();
  res.json({
    ok: true,
    service: 'skybridge-msfs-server',
    version: '0.1.0-stage1',
    activeFlights: activeFlights.size,
    dispatches: db.listDispatches().length,
    storage: core.status.connected ? 'postgresql/prisma+memory-cache+json-snapshot' : 'local-json+memory-cache',
    database: core.status,
    coreCounts: core.counts,
    time: new Date().toISOString()
  });
});


app.get('/api/v1/auth/config', (_req, res) => {
  res.json({
    qqConfigured: Boolean(config.qqConnectAppId && config.qqConnectAppKey && config.qqConnectRedirectUri),
    devQqLoginEnabled: config.devQqLoginEnabled,
    redirectUri: config.qqConnectRedirectUri
  });
});

app.get('/api/v1/auth/qq/login', (req, res) => {
  if (!config.qqConnectAppId || !config.qqConnectAppKey || !config.qqConnectRedirectUri) {
    res.status(503).send('QQ 登录尚未配置。请在 server/.env 填写 QQ_CONNECT_APP_ID、QQ_CONNECT_APP_KEY 和 QQ_CONNECT_REDIRECT_URI。');
    return;
  }

  const state = crypto.randomBytes(18).toString('base64url');
  const returnTo = typeof req.query.returnTo === 'string' ? req.query.returnTo : 'home';
  qqStateStore.set(state, { returnTo, createdAt: Date.now() });

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: config.qqConnectAppId,
    redirect_uri: config.qqConnectRedirectUri,
    state
  });
  res.redirect(`https://graph.qq.com/oauth2.0/authorize?${params.toString()}`);
});

app.get('/api/v1/auth/qq/callback', asyncRoute(async (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const stateRecord = qqStateStore.get(state);
  qqStateStore.delete(state);

  if (!code || !stateRecord || Date.now() - stateRecord.createdAt > 10 * 60 * 1000) {
    res.redirect(`${config.webOrigin}/?auth_error=${encodeURIComponent('QQ 登录状态已失效，请重试。')}#login`);
    return;
  }

  try {
    const accessToken = await fetchQqAccessToken(code);
    const openId = await fetchQqOpenId(accessToken);
    const userInfo = await fetchQqUserInfo(accessToken, openId);
    const result = await coreDb.qqLogin({
      openId,
      nickname: userInfo.nickname,
      avatarUrl: userInfo.figureurl_qq_2 || userInfo.figureurl_qq_1 || userInfo.figureurl_2 || userInfo.figureurl_1,
      raw: userInfo
    }, requestMeta(req)) as any;
    res.redirect(authSuccessRedirect(result.token, stateRecord.returnTo || 'home'));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'QQ 登录失败。';
    res.redirect(`${config.webOrigin}/?auth_error=${encodeURIComponent(message)}#login`);
  }
}));

app.post('/api/v1/auth/qq/dev-login', asyncRoute(async (req, res) => {
  if (!config.devQqLoginEnabled) {
    res.status(403).json({ error: 'DEV_QQ_LOGIN_ENABLED=false，当前禁止本地模拟 QQ 登录。' });
    return;
  }
  const result = await coreDb.devQqLogin({
    openId: String(req.body.openId || req.body.qqOpenId || '').trim(),
    nickname: String(req.body.nickname || req.body.qqNickname || '本地 QQ 测试用户').trim(),
    avatarUrl: String(req.body.avatarUrl || '').trim() || undefined,
    qqNumber: String(req.body.qqNumber || '').trim() || undefined,
    raw: { dev: true }
  }, requestMeta(req));
  res.json({ ok: true, ...(result as any) });
}));

app.post('/api/v1/auth/qq/dev-register', asyncRoute(async (req, res) => {
  if (!config.devQqLoginEnabled) {
    res.status(403).json({ error: 'DEV_QQ_LOGIN_ENABLED=false，当前禁止本地模拟 QQ 注册。' });
    return;
  }
  const result = await coreDb.devQqRegister({
    openId: String(req.body.openId || req.body.qqOpenId || '').trim(),
    nickname: String(req.body.nickname || req.body.qqNickname || req.body.displayName || '本地 QQ 测试用户').trim(),
    invitationCode: String(req.body.invitationCode || '').trim(),
    displayName: String(req.body.displayName || req.body.nickname || '').trim() || undefined,
    callsign: String(req.body.callsign || '').trim() || undefined,
    email: String(req.body.email || '').trim() || undefined,
    avatarUrl: String(req.body.avatarUrl || '').trim() || undefined,
    qqNumber: String(req.body.qqNumber || '').trim() || undefined,
    department: String(req.body.department || '').trim() || undefined,
    raw: { dev: true }
  }, requestMeta(req));
  res.status(201).json({ ok: true, ...(result as any) });
}));

app.get('/api/v1/auth/me', asyncRoute(async (req, res) => {
  const session = await getRequiredUser(req, res);
  if (!session) return;
  res.json({ ok: true, session, user: session.user });
}));

app.post('/api/v1/auth/logout', asyncRoute(async (req, res) => {
  const token = tokenFromRequest(req);
  if (token) await coreDb.revokeSession(token);
  res.json({ ok: true });
}));

app.put('/api/v1/users/me', asyncRoute(async (req, res) => {
  const session = await getRequiredUser(req, res);
  if (!session) return;
  const user = await coreDb.updateMyProfile(session.user.id, req.body);
  res.json({ ok: true, user });
}));

app.post('/api/v1/membership/applications', asyncRoute(async (req, res) => {
  const session = await getRequiredUser(req, res);
  if (!session) return;
  const application = await coreDb.submitMembershipApplication(session.user.id, req.body);
  res.status(201).json({ ok: true, application });
}));

app.post('/api/v1/admin/auth/login', asyncRoute(async (req, res) => {
  const userSession = await getRequiredUser(req, res, true);
  if (!userSession) return;
  const result = await coreDb.adminLogin({ username: String(req.body.username || ''), password: String(req.body.password || '') }, requestMeta(req), userSession.user.id);
  res.json({ ok: true, ...(result as any) });
}));

app.get('/api/v1/admin/auth/me', asyncRoute(async (req, res) => {
  const session = await getRequiredAdmin(req, res);
  if (!session) return;
  res.json({ ok: true, session, user: session.user });
}));

app.get('/api/v1/admin/membership/applications', asyncRoute(async (req, res) => {
  const adminSession = await getRequiredAdmin(req, res);
  if (!adminSession) return;
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  res.json({ applications: await coreDb.listMembershipApplications(status) });
}));

app.post('/api/v1/admin/membership/applications/:id/approve', asyncRoute(async (req, res) => {
  const adminSession = await getRequiredAdmin(req, res);
  if (!adminSession) return;
  const result = await coreDb.approveMembershipApplication(req.params.id, adminSession.user.id, String(req.body.reviewerNote || ''));
  res.json({ ok: true, ...(result as any) });
}));

app.post('/api/v1/admin/membership/applications/:id/reject', asyncRoute(async (req, res) => {
  const adminSession = await getRequiredAdmin(req, res);
  if (!adminSession) return;
  const application = await coreDb.rejectMembershipApplication(req.params.id, adminSession.user.id, String(req.body.reviewerNote || ''));
  res.json({ ok: true, application });
}));

app.get('/api/v1/admin/invitation-codes', asyncRoute(async (req, res) => {
  const adminSession = await getRequiredAdmin(req, res);
  if (!adminSession) return;
  res.json({ invitationCodes: await coreDb.listInvitationCodes() });
}));

app.post('/api/v1/admin/invitation-codes', asyncRoute(async (req, res) => {
  const adminSession = await getRequiredAdmin(req, res);
  if (!adminSession) return;
  const invitationCode = await coreDb.createInvitationCode(req.body, adminSession.user.id);
  res.status(201).json({ ok: true, invitationCode });
}));

app.put('/api/v1/admin/users/:id', asyncRoute(async (req, res) => {
  const adminSession = await getRequiredAdmin(req, res);
  if (!adminSession) return;
  const user = await coreDb.adminUpdateUser(req.params.id, req.body, adminSession.user.id);
  res.json({ ok: true, user });
}));

app.delete('/api/v1/admin/users/:id', asyncRoute(async (req, res) => {
  const adminSession = await getRequiredAdmin(req, res);
  if (!adminSession) return;
  const result = await coreDb.adminDeleteUser(req.params.id, adminSession.user.id);
  res.json({ ok: true, ...(result as any) });
}));

app.get('/api/v1/flights/active', (_req, res) => {
  res.json({ flights: listPublicFlights() });
});

async function handleCancelFlight(req: Request, res: Response): Promise<void> {
  const id = String(req.params.id || '').trim();
  const reason = String(req.body?.reason || req.query.reason || 'manual-web-cancel');

  if (!id) {
    res.status(400).json({ error: 'flight id is required' });
    return;
  }

  const matches = findFlightsForCancellation(id);
  if (matches.length === 0) {
    rememberCancelledFlight(id);
    await coreDb.markAcarsSessionEnded(id, 'CANCELLED');
    res.status(404).json({
      ok: false,
      error: 'Flight is not active. A cancellation tombstone was recorded for the provided id.',
      id
    });
    return;
  }

  const cancelled = [];
  for (const flight of matches) {
    rememberCancelledFlight(id, flight);
    activeFlights.delete(flight.id);
    db.removeActiveFlightSnapshot(flight.id);
    await coreDb.markAcarsSessionEnded(flight.sessionId, 'CANCELLED');
    io.emit('flight:remove', { id: flight.id, callsign: flight.callsign, reason });
    cancelled.push(publicFlight(flight));
  }

  res.json({ ok: true, cancelled, reason });
}

app.delete('/api/v1/flights/:id', (req, res) => void handleCancelFlight(req, res));
app.post('/api/v1/flights/:id/cancel', (req, res) => void handleCancelFlight(req, res));

function handleAcarsPosition(req: Request, res: Response): void {
  try {
    const telemetry = normalizeTelemetry(req.body);

    if (isTelemetryCancelled(telemetry.sessionId, telemetry.callsign)) {
      res.status(409).json({
        ok: false,
        error: 'This flight was manually ended from the web console. Stop the current ACARS sender or start a new session.',
        sessionId: telemetry.sessionId,
        callsign: telemetry.callsign
      });
      return;
    }

    const previous = activeFlights.get(telemetry.sessionId) || activeFlights.get(telemetry.callsign);
    const merged = mergeActiveFlight(previous, telemetry);

    activeFlights.set(merged.id, merged);
    db.appendTelemetry(telemetry);
    db.upsertActiveFlightSnapshot(merged);
    void coreDb.recordTelemetry(telemetry, merged).catch(error => {
      console.warn('Failed to persist telemetry to Stage 1 database:', error);
    });

    const payload = publicFlight(merged);
    io.emit('flight:update', payload);
    res.status(202).json({ ok: true, flight: payload });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid ACARS payload.';
    res.status(400).json({ error: message });
  }
}

app.post('/api/v1/acars/position', requireAcarsKey, handleAcarsPosition);

// User-authenticated bridge for the C++ monitoring client.
// It mirrors /api/v1/acars/position into the existing activeFlights map,
// so the website can show the aircraft online without exposing ACARS_API_KEY to players.
app.post('/api/v1/monitoring/client/acars-position', asyncRoute(async (req, res) => {
  const session = await getRequiredUser(req, res, true);
  if (!session) return;

  try {
    const body: Record<string, unknown> = { ...(req.body || {}) };
    const user = session.user || {};

    body.sessionId = body.sessionId || body.monitoringSessionId || body.dispatchId || body.callsign || `SKY-${Date.now()}`;
    body.callsign = body.callsign || body.flightNumber || body.dispatchCallsign || body.dispatchId || user.callsign || body.sessionId;
    body.flightNumber = body.flightNumber || body.callsign;
    body.pilotId = user.id;
    body.userId = user.id;
    body.aircraftType = body.aircraftType || body.type || 'UNK';
    body.dep = body.dep || body.origin || '';
    body.arr = body.arr || body.destination || '';
    body.source = 'monitoring-client';

    const telemetry = normalizeTelemetry(body as any);

    if (isTelemetryCancelled(telemetry.sessionId, telemetry.callsign)) {
      res.status(409).json({
        ok: false,
        error: 'This monitoring session was manually ended from the web console.',
        sessionId: telemetry.sessionId,
        callsign: telemetry.callsign
      });
      return;
    }

    const previous = activeFlights.get(telemetry.sessionId) || activeFlights.get(telemetry.callsign);
    const merged = mergeActiveFlight(previous, telemetry);

    activeFlights.set(merged.id, merged);
    db.appendTelemetry(telemetry);
    db.upsertActiveFlightSnapshot(merged);
    void coreDb.recordTelemetry(telemetry, merged).catch(error => {
      console.warn('Failed to persist monitoring telemetry to Stage 1 database:', error);
    });

    const payload = publicFlight(merged);
    io.emit('flight:update', payload);
    res.status(202).json({ ok: true, flight: payload });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid monitoring telemetry payload.';
    res.status(400).json({ error: message });
  }
}));


async function handleManualDispatch(req: Request, res: Response): Promise<void> {
  const now = new Date().toISOString();
  const callsign = String(req.body.callsign || req.body.flightNumber || `SKY${Date.now().toString().slice(-4)}`).trim().toUpperCase();
  const id = String(req.body.id || callsign).trim().toUpperCase();

  const dispatch: DispatchRecord = {
    id,
    callsign,
    dep: String(req.body.dep || req.body.origin || '').trim().toUpperCase(),
    arr: String(req.body.arr || req.body.destination || '').trim().toUpperCase(),
    aircraftType: String(req.body.aircraftType || req.body.type || 'B738').trim().toUpperCase(),
    route: String(req.body.route || ''),
    altitude: String(req.body.altitude || req.body.cruiseAltitude || ''),
    remarks: String(req.body.remarks || ''),
    createdAt: req.body.createdAt || now,
    updatedAt: now
  };

  db.upsertDispatch(dispatch);
  await coreDb.recordManualDispatch(dispatch);
  io.emit('dispatch:update', dispatch);
  res.status(201).json({ ok: true, dispatch });
}

app.post('/api/v1/dispatches/manual', (req, res) => void handleManualDispatch(req, res));

app.get('/api/v1/dispatches', asyncRoute(async (_req, res) => {
  const coreStatus = await coreDb.status();
  if (coreStatus.connected) {
    res.json({ dispatches: await coreDb.listDispatches() });
    return;
  }
  res.json({ dispatches: db.listDispatches() });
}));

app.get('/api/v1/flight-schedules', asyncRoute(async (req, res) => {
  res.json({ schedules: await coreDb.listFlightSchedules({ view: String(req.query.view || ''), date: String(req.query.date || '') }) });
}));

app.post('/api/v1/flight-schedules/:id/select', asyncRoute(async (req, res) => {
  const session = await getRequiredUser(req, res);
  if (!session) return;
  const dispatch = await coreDb.selectFlightSchedule(req.params.id, session.user.id, {
    occurrenceKey: String(req.body?.occurrenceKey || ''),
    plannedDepartureAt: String(req.body?.plannedDepartureAt || ''),
    plannedArrivalAt: String(req.body?.plannedArrivalAt || '')
  });
  io.emit('dispatch:update', dispatch);
  res.json({ ok: true, dispatch });
}));

app.post('/api/v1/admin/flight-schedules', asyncRoute(async (req, res) => {
  const adminSession = await getRequiredAdmin(req, res);
  if (!adminSession) return;
  const result = await coreDb.createFlightSchedule(req.body, adminSession.user.id);
  io.emit('dispatch:update', result);
  res.status(201).json({ ok: true, ...(result as Record<string, unknown>) });
}));

app.post('/api/v1/admin/flight-schedules/:id/cancel', asyncRoute(async (req, res) => {
  const adminSession = await getRequiredAdmin(req, res);
  if (!adminSession) return;
  const result = await coreDb.cancelFlightSchedule(req.params.id, adminSession.user.id, String(req.body?.reason || '管理员手动取消排班'));
  io.emit('dispatch:update', result);
  res.json({ ok: true, ...(result as Record<string, unknown>) });
}));


app.post('/api/v1/admin/flight-schedules/:id/route', asyncRoute(async (req, res) => {
  const adminSession = await getRequiredAdmin(req, res);
  if (!adminSession) return;
  const result = await coreDb.updateFlightScheduleRoute(req.params.id, req.body || {}, adminSession.user.id);
  io.emit('dispatch:update', result);
  res.json({ ok: true, ...(result as Record<string, unknown>) });
}));

app.delete('/api/v1/admin/flight-schedules/:id', asyncRoute(async (req, res) => {
  const adminSession = await getRequiredAdmin(req, res);
  if (!adminSession) return;
  const result = await coreDb.deleteFlightSchedule(req.params.id, adminSession.user.id);
  io.emit('dispatch:update', result);
  res.json({ ok: true, ...(result as Record<string, unknown>) });
}));

app.post('/api/v1/dispatches/:id/select', asyncRoute(async (req, res) => {
  const session = await getRequiredUser(req, res);
  if (!session) return;
  const dispatch = await coreDb.selectDispatch(req.params.id, session.user.id);
  io.emit('dispatch:update', dispatch);
  res.json({ ok: true, dispatch });
}));

async function getDispatchAccess(req: Request, res: Response): Promise<{ userId?: string; isAdmin: boolean } | null> {
  const adminToken = req.header('x-admin-session-token');
  if (adminToken) {
    const session = await coreDb.getSession(adminToken, 'ADMIN') as any;
    if (!session?.user?.isAdmin) {
      res.status(403).json({ error: '管理员登录无效或权限不足。' });
      return null;
    }
    return { userId: session.user.id, isAdmin: true };
  }
  const session = await getRequiredUser(req, res);
  if (!session) return null;
  return { userId: session.user.id, isAdmin: false };
}

app.get('/api/v1/dispatches/:id/package', asyncRoute(async (req, res) => {
  const access = await getDispatchAccess(req, res);
  if (!access) return;
  const dispatch = await coreDb.getDispatchPackage(req.params.id, access.userId, access.isAdmin);
  res.json({ ok: true, dispatch });
}));

app.post('/api/v1/dispatches/:id/briefing/refresh', asyncRoute(async (req, res) => {
  const access = await getDispatchAccess(req, res);
  if (!access) return;
  const dispatch = await coreDb.refreshDispatchBriefing(req.params.id, access.userId, access.isAdmin);
  io.emit('dispatch:update', dispatch);
  res.json({ ok: true, dispatch });
}));

app.post('/api/v1/dispatches/:id/simbrief/import', asyncRoute(async (req, res) => {
  const access = await getDispatchAccess(req, res);
  if (!access) return;
  try {
    const dispatch = await coreDb.importSimbriefToDispatch(req.params.id, req.body || {}, access.userId, access.isAdmin);
    io.emit('dispatch:update', dispatch);
    res.json({ ok: true, dispatch });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'SimBrief OFP 导入失败。';
    res.status(400).json({ error: message, stage: 'simbrief-import' });
  }
}));

app.post('/api/v1/dispatches/:id/route', asyncRoute(async (req, res) => {
  const access = await getDispatchAccess(req, res);
  if (!access) return;
  const dispatch = await coreDb.updateDispatchRoute(req.params.id, req.body || {}, access.userId, access.isAdmin);
  io.emit('dispatch:update', dispatch);
  res.json({ ok: true, dispatch });
}));

app.post('/api/v1/dispatches/:id/cancel-selection', asyncRoute(async (req, res) => {
  const access = await getDispatchAccess(req, res);
  if (!access) return;
  const dispatch = await coreDb.cancelDispatchSelection(req.params.id, access.userId, access.isAdmin);
  io.emit('dispatch:update', dispatch);
  res.json({ ok: true, dispatch });
}));

app.get('/api/v1/dispatch/sources', (_req, res) => {
  res.json({
    ok: true,
    sources: [
      { code: 'weather-awc', name: 'NOAA Aviation Weather Center Data API', use: 'METAR/TAF only for departure, arrival and alternates; no route-fix ICAO guessing', auth: 'none', endpoint: 'https://aviationweather.gov/api/data' },
      { code: 'simbrief-fetch', name: 'SimBrief latest OFP fetcher', use: 'authoritative dispatch data after validating aircraft, origin, destination and schedule time tolerance', auth: 'SimBrief username or user id' },
      { code: 'pilot-route-edit', name: 'Pilot editable route text', use: 'allows pilot to update route after MSFS 2024 Flight Planner/EFB planning without implying a web API integration', auth: 'logged-in assigned pilot' }
    ],
    note: 'Stage 4.3 将排班表与签派查看分离：管理员发布周排班，飞行员领取排班后在签派页导入并校验 SimBrief OFP；本站不再使用本地估算作为正式燃油/载荷来源。'
  });
});

app.post('/api/v1/admin/dispatches', asyncRoute(async (req, res) => {
  const adminSession = await getRequiredAdmin(req, res);
  if (!adminSession) return;
  const dispatch = await coreDb.createDispatch(req.body, adminSession.user.id);
  io.emit('dispatch:update', dispatch);
  res.status(201).json({ ok: true, dispatch });
}));

app.delete('/api/v1/admin/dispatches/:id', asyncRoute(async (req, res) => {
  const adminSession = await getRequiredAdmin(req, res);
  if (!adminSession) return;

  let result: any | null = null;
  let coreDeleteError: unknown = null;
  try {
    result = await coreDb.adminDeleteDispatch(req.params.id, adminSession.user.id);
  } catch (error) {
    coreDeleteError = error;
  }

  const deletedDispatch = result?.dispatch;
  const jsonDeleteKeys = [req.params.id, deletedDispatch?.id, deletedDispatch?.dbId, deletedDispatch?.callsign, deletedDispatch?.flightNumber]
    .filter(Boolean)
    .map(value => String(value));
  const removedFromJson = jsonDeleteKeys.reduce((removed, value) => db.removeDispatch(value) || removed, false);

  if (!result && !removedFromJson) {
    throw coreDeleteError instanceof Error ? coreDeleteError : new Error('签派不存在或已被删除。');
  }

  io.emit('dispatch:update', { deleted: true, id: req.params.id });
  res.json({
    ok: true,
    deleted: true,
    ...(result || { dispatch: { id: req.params.id } }),
    jsonFallbackDeleted: removedFromJson
  });
}));

app.get('/api/v1/core/status', async (_req, res) => {
  res.json(await coreDb.summary());
});

app.get('/api/v1/core/models', async (_req, res) => {
  const summary = await coreDb.summary();
  res.json({ models: summary.models, counts: summary.counts, status: summary.status });
});

app.get('/api/v1/users', async (_req, res) => {
  res.json({ users: await coreDb.listUsers() });
});

app.post('/api/v1/users', async (req, res) => {
  try {
    const user = await coreDb.createUser(req.body);
    res.status(201).json({ ok: true, user });
  } catch (error) {
    res.status(503).json({ error: error instanceof Error ? error.message : 'Failed to create user.' });
  }
});

app.get('/api/v1/aircraft-models', async (_req, res) => {
  res.json({ aircraftModels: await coreDb.listAircraftModels() });
});

app.post('/api/v1/aircraft-models', async (req, res) => {
  try {
    const aircraftModel = await coreDb.createAircraftModel(req.body);
    res.status(201).json({ ok: true, aircraftModel });
  } catch (error) {
    res.status(503).json({ error: error instanceof Error ? error.message : 'Failed to create aircraft model.' });
  }
});

app.post('/api/v1/admin/aircraft-models', asyncRoute(async (req, res) => {
  const adminSession = await getRequiredAdmin(req, res);
  if (!adminSession) return;
  const aircraftModel = await coreDb.createAircraftModel(req.body);
  res.status(201).json({ ok: true, aircraftModel });
}));

async function handleAdminUpdateAircraftModel(req: Request, res: Response) {
  const adminSession = await getRequiredAdmin(req, res);
  if (!adminSession) return;
  const aircraftModel = await coreDb.updateAircraftModel(req.params.id, req.body, adminSession.user.id);
  res.json({ ok: true, aircraftModel });
}

app.put('/api/v1/admin/aircraft-models/:id', asyncRoute(handleAdminUpdateAircraftModel));
app.patch('/api/v1/admin/aircraft-models/:id', asyncRoute(handleAdminUpdateAircraftModel));

app.delete('/api/v1/admin/aircraft-models/:id', asyncRoute(async (req, res) => {
  const adminSession = await getRequiredAdmin(req, res);
  if (!adminSession) return;
  const result = await coreDb.adminDeleteAircraftModel(req.params.id, adminSession.user.id);
  res.json({ ok: true, ...(result as Record<string, unknown>) });
}));

app.get('/api/v1/routes', async (_req, res) => {
  res.json({ routes: await coreDb.listRoutes() });
});

app.post('/api/v1/routes', async (req, res) => {
  try {
    const route = await coreDb.createRoute(req.body);
    res.status(201).json({ ok: true, route });
  } catch (error) {
    res.status(503).json({ error: error instanceof Error ? error.message : 'Failed to create route.' });
  }
});

app.get('/api/v1/fleet', async (_req, res) => {
  const fleetAircraft = await coreDb.listFleetAircraft() as any[];
  let dispatches: any[] = [];
  try {
    const coreStatus = await coreDb.status();
    dispatches = coreStatus.connected ? await coreDb.listDispatches() as any[] : db.listDispatches();
  } catch {
    dispatches = db.listDispatches();
  }
  res.json({ fleetAircraft: enrichFleetAircraftWithMonitoring(fleetAircraft, dispatches) });
});

app.post('/api/v1/fleet', async (req, res) => {
  try {
    const fleetAircraft = await coreDb.createFleetAircraft(req.body);
    res.status(201).json({ ok: true, fleetAircraft });
  } catch (error) {
    res.status(503).json({ error: error instanceof Error ? error.message : 'Failed to create fleet aircraft.' });
  }
});

app.post('/api/v1/admin/fleet', asyncRoute(async (req, res) => {
  const adminSession = await getRequiredAdmin(req, res);
  if (!adminSession) return;
  const fleetAircraft = await coreDb.createFleetAircraft(req.body);
  res.status(201).json({ ok: true, fleetAircraft });
}));

app.put('/api/v1/admin/fleet/:id', asyncRoute(async (req, res) => {
  const adminSession = await getRequiredAdmin(req, res);
  if (!adminSession) return;
  const fleetAircraft = await coreDb.updateFleetAircraft(req.params.id, req.body, adminSession.user.id);
  res.json({ ok: true, fleetAircraft });
}));

app.patch('/api/v1/admin/fleet/:id', asyncRoute(async (req, res) => {
  const adminSession = await getRequiredAdmin(req, res);
  if (!adminSession) return;
  const fleetAircraft = await coreDb.updateFleetAircraft(req.params.id, req.body, adminSession.user.id);
  res.json({ ok: true, fleetAircraft });
}));

app.delete('/api/v1/admin/fleet/:id', asyncRoute(async (req, res) => {
  const adminSession = await getRequiredAdmin(req, res);
  if (!adminSession) return;
  const result = await coreDb.adminDeleteFleetAircraft(req.params.id, adminSession.user.id);
  res.json({ ok: true, ...(result as Record<string, unknown>) });
}));

app.get('/api/v1/simbrief/latest', async (req, res) => {
  try {
    const username = typeof req.query.username === 'string' ? req.query.username : undefined;
    const userid = typeof req.query.userid === 'string' ? req.query.userid : undefined;
    const result = await fetchLatestSimbrief({ username, userid });
    res.json({ ok: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to fetch SimBrief OFP.';
    res.status(502).json({ error: message });
  }
});

app.get('/api/v1/acars/phases/example', (_req, res) => {
  res.json({
    example: inferPhase({ altitudeFt: 12000, groundSpeedKt: 310, verticalSpeedFpm: 1500, onGround: false })
  });
});

registerMonitoringProgramRoutes(app, io, {
  coreDb,
  getRequiredUser,
  getRequiredAdmin
});

registerMonitorLaunchInfoRoutes(app, io, {
  coreDb,
  getRequiredUser
});

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('API error:', error);
  res.status(500).json({ error: error instanceof Error ? error.message : '服务器内部错误。' });
});

// 旧 MVP 接口兼容层：方便你逐步迁移旧脚本。
app.get('/api/health', (_req, res) => res.redirect(308, '/api/v1/health'));
app.get('/api/flights/active', (_req, res) => res.redirect(308, '/api/v1/flights/active'));
app.get('/api/dispatches', (_req, res) => res.redirect(308, '/api/v1/dispatches'));
app.post('/api/acars/position', requireAcarsKey, handleAcarsPosition);
app.post('/api/dispatch/manual', (req, res) => void handleManualDispatch(req, res));
app.delete('/api/flights/:id', (req, res) => void handleCancelFlight(req, res));

const webDist = path.resolve(__dirname, '..', '..', 'web', 'dist');
app.use(express.static(webDist));
app.get('*', (_req, res, next) => {
  const indexHtml = path.join(webDist, 'index.html');
  res.sendFile(indexHtml, error => {
    if (error) next();
  });
});

function shutdown() {
  void coreDb.disconnect().finally(() => process.exit(0));
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

httpServer.listen(config.port, async () => {
  const status = await coreDb.status();
  console.log(`Skybridge MSFS Stage1 API listening on http://localhost:${config.port}`);
  console.log(`ACARS endpoint: http://localhost:${config.port}/api/v1/acars/position`);
  console.log(`Local JSON snapshot file: ${config.dataFile}`);
  console.log(`Stage1 database: ${status.connected ? 'connected' : 'not connected'} (${status.provider})`);
  if (status.error) console.log(`Stage1 database note: ${status.error}`);
});
