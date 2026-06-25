import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Express, Request, Response } from 'express';
import type { Server } from 'socket.io';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_PATH = path.resolve(__dirname, '..', 'data', 'monitoring-program-db.json');
const DEFAULT_HOME_AIRPORT = 'ZSNJ';

type MonitoringDb = {
  version?: number;
  userProfiles?: Record<string, any>;
  userLocations?: Record<string, any>;
  aircraftLocations?: Record<string, any>;
  sessions?: Record<string, any>;
  reports?: Record<string, any>;
  dispatchAircraftAssignments?: Record<string, any>;
  dispatchUploadStates?: Record<string, any>;
};

export interface MonitorLaunchRouteDeps {
  coreDb: any;
  getRequiredUser: (req: Request, res: Response, active?: boolean) => Promise<any | null>;
}

function cleanKey(value: unknown): string {
  return String(value ?? '').trim().toUpperCase();
}

function commonAircraftCode(value: unknown): string {
  // Strict normalization only. The launch-info route compares configured fleet/schedule codes;
  // it must not treat nearby variants as the same aircraft type.
  return cleanKey(value).replace(/[^A-Z0-9]/g, '');
}

function dispatchKey(dispatch: any): string {
  return cleanKey(dispatch?.dbId || dispatch?.id || dispatch?.dispatchId || '');
}

function dispatchAircraftType(dispatch: any): string {
  return commonAircraftCode(dispatch?.aircraftType || dispatch?.aircraftModel?.code || dispatch?.aircraftModelCode || dispatch?.monitorLaunchInfo?.aircraftType || '');
}

function fleetRegistration(aircraft: any): string {
  return cleanKey(aircraft?.registration || aircraft?.tailNumber || aircraft?.id || '');
}

function fleetAircraftType(aircraft: any): string {
  return commonAircraftCode(aircraft?.aircraftModel?.code || aircraft?.aircraftModel?.icaoType || aircraft?.aircraftModelCode || aircraft?.type || '');
}

function loadDb(): MonitoringDb {
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8')) as MonitoringDb;
    return {
      version: parsed.version || 1,
      userProfiles: parsed.userProfiles || {},
      userLocations: parsed.userLocations || {},
      aircraftLocations: parsed.aircraftLocations || {},
      sessions: parsed.sessions || {},
      reports: parsed.reports || {},
      dispatchAircraftAssignments: parsed.dispatchAircraftAssignments || {},
      dispatchUploadStates: parsed.dispatchUploadStates || {}
    };
  } catch {
    return { version: 2, userProfiles: {}, userLocations: {}, aircraftLocations: {}, sessions: {}, reports: {}, dispatchAircraftAssignments: {}, dispatchUploadStates: {} };
  }
}

function saveDb(db: MonitoringDb): void {
  fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
  fs.writeFileSync(DATA_PATH, JSON.stringify({
    version: db.version || 1,
    userProfiles: db.userProfiles || {},
    userLocations: db.userLocations || {},
    aircraftLocations: db.aircraftLocations || {},
    sessions: db.sessions || {},
    reports: db.reports || {},
    dispatchAircraftAssignments: db.dispatchAircraftAssignments || {},
    dispatchUploadStates: db.dispatchUploadStates || {}
  }, null, 2), 'utf8');
}

function aircraftLocation(db: MonitoringDb, registration: string) {
  const key = cleanKey(registration);
  return (db.aircraftLocations || {})[key] || {
    registration: key,
    icao: DEFAULT_HOME_AIRPORT,
    status: 'ON_GROUND',
    source: 'default'
  };
}

const BLOCKING_UPLOAD_STATUSES = new Set(['ENROUTE', 'LANDED', 'SUBMITTED', 'APPROVED', 'COMPLETED', 'REJECTED']);
const FINAL_UPLOAD_STATUSES = new Set(['LANDED', 'SUBMITTED', 'APPROVED', 'COMPLETED', 'REJECTED']);

function monitoringSessionEnded(session: any): boolean {
  const status = cleanKey(session?.status || '');
  return Boolean(session?.uploadCompletedAt || cleanKey(session?.uploadState || '') === 'UPLOADED' || ['ENDED', 'COMPLETED', 'UPLOADED'].includes(status));
}

function dispatchUploadCompleted(db: MonitoringDb, dispatch: any): boolean {
  const key = dispatchKey(dispatch);
  const state = key ? db.dispatchUploadStates?.[key] : null;
  if (!key || !state?.uploadedAt) return false;

  const status = cleanKey(dispatch?.status || '');
  // BOOKED / PUBLISHED / DISPATCHED are pre-flight states. A stale upload marker
  // can remain when an occurrence is re-opened or a placeholder is re-used, so it must not
  // block copying fresh monitor launch credentials.
  if (!BLOCKING_UPLOAD_STATUSES.has(status)) return false;
  if (FINAL_UPLOAD_STATUSES.has(status)) return true;

  const stateSessionId = String(state?.sessionId || '');
  return Object.values(db.sessions || {}).some((session: any) => {
    if (!monitoringSessionEnded(session)) return false;
    const sessionDispatchId = cleanKey(session?.dispatchId || session?.dispatch?.dbId || session?.dispatch?.id || '');
    const sessionId = String(session?.sessionId || '');
    return sessionDispatchId === key || Boolean(stateSessionId && sessionId === stateSessionId);
  });
}

function registrationAlreadyAssigned(db: MonitoringDb, dispatch: any): string {
  const key = dispatchKey(dispatch);
  if (!key || dispatchUploadCompleted(db, dispatch)) return '';

  const direct = cleanKey(
    dispatch?.aircraftRegistration ||
    dispatch?.registration ||
    dispatch?.assignedRegistration ||
    dispatch?.assignedAircraftRegistration ||
    dispatch?.monitorLaunchInfo?.registration ||
    dispatch?.monitorLaunchInfo?.aircraftRegistration ||
    dispatch?.monitorLaunchInfo?.assignedRegistration
  );
  if (direct) return direct;

  for (const [registration, location] of Object.entries(db.aircraftLocations || {})) {
    const loc = location as any;
    if (
      cleanKey(loc?.dispatchId) === key ||
      cleanKey(loc?.reservedForDispatchId) === key ||
      cleanKey(loc?.assignedDispatchId) === key
    ) {
      return cleanKey(registration);
    }
  }
  for (const assignment of Object.values(db.dispatchAircraftAssignments || {}) as any[]) {
    if (cleanKey(assignment?.dispatchId) === key && cleanKey(assignment?.registration)) {
      return cleanKey(assignment.registration);
    }
  }

  return '';
}

const TERMINAL_DISPATCH_STATUSES = new Set(['CANCELLED', 'EXPIRED', 'LANDED', 'SUBMITTED', 'APPROVED', 'COMPLETED', 'REJECTED']);

async function findDispatch(coreDb: any, id: string, userId: string): Promise<any | null> {
  const key = cleanKey(id);
  const dispatches = (await coreDb.listDispatches() as any[]).filter(dispatch => !dispatch.userId || dispatch.userId === userId);

  // Prefer immutable database IDs / generated legacy IDs. Flight numbers and callsigns are reusable,
  // so using them as the first match can accidentally resolve to an old completed dispatch.
  const exact = dispatches.find(dispatch =>
    dispatchKey(dispatch) === key ||
    cleanKey(dispatch.id) === key ||
    cleanKey(dispatch.dbId) === key ||
    cleanKey(dispatch.legacyId) === key ||
    cleanKey(dispatch.dispatchId) === key
  );
  if (exact) return exact;

  const sameFlightNumber = dispatches.filter(dispatch => cleanKey(dispatch.callsign) === key || cleanKey(dispatch.flightNumber) === key);
  return sameFlightNumber.find(dispatch => !TERMINAL_DISPATCH_STATUSES.has(cleanKey(dispatch.status || ''))) || sameFlightNumber[0] || null;
}

async function chooseAvailableAircraft(coreDb: any, db: MonitoringDb, dispatch: any, userId: string, reserve = true): Promise<{ registration: string; aircraft?: any; error?: string }> {
  const already = registrationAlreadyAssigned(db, dispatch);
  if (already) return { registration: already };

  const dep = cleanKey(dispatch?.dep);
  const aircraftType = dispatchAircraftType(dispatch);
  if (!dep || !aircraftType) {
    return { registration: '', error: '该签派缺少出发机场或机型信息，不能生成监控登录信息。' };
  }

  let fleet: any[] = [];
  try {
    fleet = await coreDb.listFleetAircraft();
  } catch {
    fleet = [];
  }

  const dispatchId = dispatchKey(dispatch);
  const assignments = Object.values(db.dispatchAircraftAssignments || {}).filter((assignment: any) => !db.dispatchUploadStates?.[cleanKey(assignment?.dispatchId)]?.uploadedAt) as any[];

  const candidates = fleet
    .map((aircraft: any) => {
      const registration = fleetRegistration(aircraft);
      const location = aircraftLocation(db, registration);
      return { aircraft, registration, location };
    })
    .filter(item => item.registration)
    .filter(item => !assignments.some((assignment: any) => cleanKey(assignment?.registration) === item.registration && cleanKey(assignment?.dispatchId) !== dispatchId))
    .filter(item => fleetAircraftType(item.aircraft) === aircraftType)
    .filter(item => cleanKey(item.location?.icao) === dep)
    .filter(item => {
      const status = cleanKey(item.location?.status || 'ON_GROUND');
      const reservedFor = cleanKey(item.location?.reservedForDispatchId || item.location?.dispatchId || item.location?.assignedDispatchId || '');
      const reservedUser = String(item.location?.reservedForUserId || item.location?.userId || '');
      if (status === 'IN_FLIGHT') return false;
      if (status === 'RESERVED' && reservedFor && reservedFor !== dispatchId) return false;
      if (status === 'RESERVED' && reservedUser && reservedUser !== userId) return false;
      return true;
    })
    .sort((a, b) => a.registration.localeCompare(b.registration));

  if (!candidates.length) {
    return {
      registration: '',
      error: `${dep} 当前没有 ${aircraftType} 可用飞机，不能生成监控登录信息。请将飞机调入出发机场，或选择其他签派。`
    };
  }

  const selected = candidates[0];
  if (reserve) {
    const boundAt = new Date().toISOString();
    db.aircraftLocations = db.aircraftLocations || {};
    db.aircraftLocations[selected.registration] = {
      ...selected.location,
      registration: selected.registration,
      icao: dep,
      status: 'RESERVED',
      label: '正在值机',
      source: 'monitor-launch-info',
      dispatchId,
      reservedForDispatchId: dispatchId,
      assignedDispatchId: dispatchId,
      userId,
      reservedForUserId: userId,
      aircraftType,
      sessionId: null,
      uploadCompletedAt: null,
      boundAt
    };
    db.dispatchAircraftAssignments = db.dispatchAircraftAssignments || {};
    db.dispatchAircraftAssignments[dispatchId] = {
      ...(db.dispatchAircraftAssignments[dispatchId] || {}),
      dispatchId,
      registration: selected.registration,
      dep,
      aircraftType,
      source: 'monitor-launch-info',
      userId,
      sessionId: null,
      uploadCompletedAt: null,
      boundAt,
      updatedAt: boundAt
    };
    saveDb(db);
  }

  return { registration: selected.registration, aircraft: selected.aircraft };
}

function tokenFromRequest(req: Request): string {
  const auth = req.header('authorization') || '';
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return String(req.header('x-session-token') || '').trim();
}

function launchInfoFor(dispatch: any, registration: string, req: Request) {
  const serverUrl = `${req.protocol}://${req.get('host')}`;
  const dispatchId = dispatchKey(dispatch);
  const aircraftType = dispatchAircraftType(dispatch);

  return {
    kind: 'SKYBRIDGE_FLIGHT_MONITOR_LAUNCH',
    version: 3,
    serverUrl,
    token: tokenFromRequest(req),
    dispatchId,
    registration,
    aircraftRegistration: registration,
    assignedRegistration: registration,
    assignedAircraftRegistration: registration,
    callsign: String(dispatch?.callsign || dispatch?.flightNumber || ''),
    flightNumber: String(dispatch?.flightNumber || dispatch?.callsign || ''),
    dep: cleanKey(dispatch?.dep),
    arr: cleanKey(dispatch?.arr),
    aircraftType
  };
}

function enrichDispatch(dispatch: any, launchInfo: any) {
  return {
    ...dispatch,
    aircraftRegistration: launchInfo.registration,
    registration: launchInfo.registration,
    assignedRegistration: launchInfo.registration,
    assignedAircraftRegistration: launchInfo.registration,
    monitorLaunchInfo: launchInfo
  };
}

export function registerMonitorLaunchInfoRoutes(app: Express, io: Server, deps: MonitorLaunchRouteDeps): void {
  app.get('/api/v1/monitoring/client/launch-info/:dispatchId', async (req: Request, res: Response) => {
    const session = await deps.getRequiredUser(req, res, true);
    if (!session) return;

    const dispatch = await findDispatch(deps.coreDb, req.params.dispatchId, session.user.id);
    if (!dispatch) {
      res.status(404).json({ ok: false, error: '找不到该签派，或该签派不属于当前用户。' });
      return;
    }

    const db = loadDb();
    if (dispatchUploadCompleted(db, dispatch)) {
      res.status(409).json({ ok: false, error: '该签派已经 End & Upload，监控绑定已结束。' });
      return;
    }

    const status = cleanKey(dispatch.status || 'BOOKED');
    if (!['BOOKED', 'DISPATCHED', 'PUBLISHED', 'ENROUTE'].includes(status)) {
      res.status(409).json({ ok: false, error: `该签派当前状态为 ${status}，不能生成监控登录信息。` });
      return;
    }

    const chosen = await chooseAvailableAircraft(deps.coreDb, db, dispatch, session.user.id);
    if (!chosen.registration) {
      res.status(409).json({ ok: false, error: chosen.error || '没有可用飞机。' });
      return;
    }

    const launchInfo = launchInfoFor(dispatch, chosen.registration, req);
    const enriched = enrichDispatch(dispatch, launchInfo);
    io.emit('monitoring:update', { type: 'monitor-launch-info', registration: chosen.registration, dispatch: enriched });
    res.json({ ok: true, launchInfo, dispatch: enriched, assignedAircraft: { registration: chosen.registration, aircraftType: dispatchAircraftType(dispatch), location: cleanKey(dispatch.dep) } });
  });

  app.get('/api/v1/monitoring/client/launch-infos', async (req: Request, res: Response) => {
    const session = await deps.getRequiredUser(req, res, true);
    if (!session) return;

    const db = loadDb();
    const dispatches = (await deps.coreDb.listDispatches() as any[])
      .filter(dispatch => !dispatch.userId || dispatch.userId === session.user.id)
      .filter(dispatch => ['BOOKED', 'DISPATCHED', 'PUBLISHED', 'ENROUTE'].includes(cleanKey(dispatch.status || 'BOOKED')))
      .filter(dispatch => !dispatchUploadCompleted(db, dispatch));

    const result = [];
    for (const dispatch of dispatches) {
      const chosen = await chooseAvailableAircraft(deps.coreDb, db, dispatch, session.user.id, false);
      if (chosen.registration) {
        const launchInfo = launchInfoFor(dispatch, chosen.registration, req);
        result.push(enrichDispatch(dispatch, launchInfo));
      } else {
        result.push({ ...dispatch, monitorLaunchError: chosen.error || '没有可用飞机。' });
      }
    }

    res.json({ ok: true, dispatches: result });
  });
}
