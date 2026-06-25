
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Express, Request, Response } from 'express';
import type { Server } from 'socket.io';
import { aircraftModelMatchesMsfs, buildAircraftMismatchMessage, knownAircraftCode, normalizeAircraftCode, resolveMsfsAircraftCode } from './aircraftIdentity.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface MonitoringRouteDeps {
  coreDb: any;
  getRequiredUser: (req: Request, res: Response, active?: boolean) => Promise<any | null>;
  getRequiredAdmin: (req: Request, res: Response) => Promise<any | null>;
}

type Dict<T> = Record<string, T>;

type MonitoringDb = {
  version: number;
  userProfiles: Dict<any>;
  userLocations: Dict<any>;
  aircraftLocations: Dict<any>;
  sessions: Dict<any>;
  reports: Dict<any>;
  dispatchAircraftAssignments?: Dict<any>;
  dispatchUploadStates?: Dict<any>;
};

const DEFAULT_HOME_AIRPORT = 'ZSNJ';
const DATA_PATH = path.resolve(__dirname, '..', 'data', 'monitoring-program-db.json');
const DISPATCH_START_TIMEOUT_MINUTES = 120;
const EXCESSIVE_DESCENT_ACCIDENT_FPM = 6000;
const START_DELAY_PENALTY_STEP_MINUTES = 5;
const START_DELAY_MAX_PENALTY = 24;
const RUNWAY_LATERAL_TOLERANCE_M = 18;
const RUNWAY_LONGITUDINAL_TOLERANCE_M = 120;

const AIRPORTS: any[] = [];
// Runway geometry is intentionally not retained on the server.
// The monitor client uploads the landing airport runway catalog read from the SimConnect Facilities API.
// If the client cannot provide a SimConnect runway catalog, the backend will not fall back to a hand-built runway table.


const SCORING_RULES = {
  startingPoints: 100,
  engineStarted: 20,
  enginesShutdown: 20,
  flapsSetBeforeTakeoff: 20,
  flapsNotRetractedBeforeParking: -20,
  preparationTime: { minSeconds: 180, maxSeconds: 10800, points: 20 },
  landing: [
    { name: 'Too soft', fromFpm: 0, toFpm: -50, points: 50 },
    { name: 'Butter', fromFpm: -50, toFpm: -100, points: 100 },
    { name: 'Perfect', fromFpm: -100, toFpm: -200, points: 100 },
    { name: 'Good', fromFpm: -200, toFpm: -300, points: 80 },
    { name: 'Hard', fromFpm: -300, toFpm: -400, points: 50 },
    { name: 'Very Hard', fromFpm: -400, toFpm: -500, points: 20 },
    { name: 'No Score', fromFpm: -500, toFpm: -99999, points: 0 }
  ],
  flightLength: [
    { maxHours: 2, points: 40, label: 'Less than 2 hours' },
    { maxHours: 3, points: 60, label: '2 hours - 3 hours' },
    { maxHours: 4, points: 80, label: '3 hours - 4 hours' },
    { maxHours: 5, points: 100, label: '4 hours - 5 hours' },
    { maxHours: 6, points: 120, label: '5 hours - 6 hours' },
    { maxHours: 7, points: 140, label: '6 hours - 7 hours' },
    { maxHours: 8, points: 160, label: '7 hours - 8 hours' },
    { maxHours: 9, points: 180, label: '8 hours - 9 hours' },
    { maxHours: 10, points: 220, label: '9 hours - 10 hours' },
    { maxHours: 11, points: 240, label: '10 hours - 11 hours' },
    { maxHours: 12, points: 280, label: '11 hours - 12 hours' },
    { maxHours: 999, points: 330, label: 'More than 12 hours' }
  ],
  fuelLandingTooLittle: { minKg: 800, points: -20 }
};

function nowIso() { return new Date().toISOString(); }
function cleanKey(value: unknown) { return String(value || '').trim().toUpperCase(); }
function validIcao(value: string) { return /^[A-Z0-9]{3,6}$/.test(cleanKey(value)); }
function round(value: number, digits = 2) { const p = Math.pow(10, digits); return Math.round(value * p) / p; }
function readJsonl(value: unknown): any[] {
  if (Array.isArray(value)) return value;
  const text = String(value || '').trim();
  if (!text) return [];
  return text.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
    try { return JSON.parse(line); } catch { return null; }
  }).filter(Boolean);
}
function haversineNm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 3440.065;
  const toRad = (deg: number) => deg * Math.PI / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}
function nearestAirport(_lat: number, _lon: number) {
  return null;
}
function projectToRunway(lat: number, lon: number, runway: any) {
  const metersPerDegLat = 111_320;
  const metersPerDegLon = Math.cos(Number(runway.lat) * Math.PI / 180) * 111_320;
  const east = (lon - Number(runway.lon)) * metersPerDegLon;
  const north = (lat - Number(runway.lat)) * metersPerDegLat;
  const theta = Number(runway.headingDeg) * Math.PI / 180;
  const along = east * Math.sin(theta) + north * Math.cos(theta);
  const lateral = east * Math.cos(theta) - north * Math.sin(theta);
  const halfLength = Number(runway.lengthM) / 2;
  const halfWidth = Number(runway.widthM) / 2;
  return {
    alongM: round(along, 1),
    lateralM: round(lateral, 1),
    inside: Math.abs(along) <= halfLength + RUNWAY_LONGITUDINAL_TOLERANCE_M
      && Math.abs(lateral) <= halfWidth + RUNWAY_LATERAL_TOLERANCE_M
  };
}

function finiteNumber(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
function directionalHeadingDiff(a: number | null | undefined, b: number | null | undefined) {
  if (!Number.isFinite(Number(a)) || !Number.isFinite(Number(b))) return 180;
  return Math.abs((((Number(a) - Number(b)) % 360) + 540) % 360 - 180);
}
function axisHeadingDiff(a: number | null | undefined, b: number | null | undefined) {
  const direct = directionalHeadingDiff(a, b);
  return Math.min(direct, Math.abs(180 - direct));
}
function normalizeRunwayEndId(value: unknown): string | null {
  const raw = String(value ?? '').trim().toUpperCase().replace(/^RWY\s*/i, '');
  if (!raw || raw === 'UNKNOWN' || raw === 'NULL' || raw === 'NONE' || raw === 'N/A' || raw === 'NA') return null;
  return raw;
}
function sanitizeAirportFacility(value: any) {
  if (!value || typeof value !== 'object') return null;
  const icao = cleanKey(value.icao || value.ident || value.airport);
  const lat = finiteNumber(value.lat ?? value.latitude);
  const lon = finiteNumber(value.lon ?? value.longitude);
  const sourceRunways = Array.isArray(value.runways) ? value.runways : [];
  const runways = sourceRunways.map((raw: any) => {
    const runwayLat = finiteNumber(raw.lat ?? raw.latitude);
    const runwayLon = finiteNumber(raw.lon ?? raw.longitude);
    const headingDeg = finiteNumber(raw.headingDeg ?? raw.heading);
    const lengthM = finiteNumber(raw.lengthM ?? raw.length);
    const widthM = finiteNumber(raw.widthM ?? raw.width);
    if (runwayLat === null || runwayLon === null || headingDeg === null || lengthM === null || widthM === null || lengthM < 150 || widthM < 3) return null;
    const primaryId = normalizeRunwayEndId(raw.primaryId);
    const secondaryId = normalizeRunwayEndId(raw.secondaryId);
    const physicalRunwayId = normalizeRunwayEndId(raw.physicalRunwayId || raw.id) || [primaryId, secondaryId].filter(Boolean).join('/') || null;
    return {
      id: physicalRunwayId,
      physicalRunwayId,
      primaryId,
      secondaryId,
      lat: runwayLat,
      lon: runwayLon,
      altitudeM: finiteNumber(raw.altitudeM ?? raw.altitude),
      headingDeg: ((headingDeg % 360) + 360) % 360,
      lengthM,
      widthM,
      slopeDeg: finiteNumber(raw.slopeDeg ?? raw.slope),
      surface: finiteNumber(raw.surface)
    };
  }).filter(Boolean);
  if (!icao || lat === null || lon === null || runways.length === 0) return null;
  return { icao, name: String(value.name || icao), lat, lon, runways, source: 'SIMCONNECT_FACILITY_RUNWAYS' };
}
function airportForTouchdown(payload: any, sample: any) {
  const lat = Number(sample?.latitude);
  const lon = Number(sample?.longitude);
  const uploaded = sanitizeAirportFacility(payload?.landingAirportFacility || payload?.airportFacility || payload?.runwayCatalog);
  if (uploaded && Number.isFinite(lat) && Number.isFinite(lon)) {
    const distanceNm = haversineNm({ lat, lon }, uploaded);
    if (distanceNm <= 30) return { ...uploaded, distanceNm };
  }
  return null;
}
function landingHeadingFor(samples: any[], touchdownIndex: number, fallbackSample: any) {
  const candidates = touchdownIndex > 0
    ? samples.slice(Math.max(0, touchdownIndex - 16), touchdownIndex + 1)
    : [fallbackSample];
  const headings = candidates
    .filter(s => s && s.onGround === false && Number(s.groundSpeedKt || 0) >= 35)
    .map(s => finiteNumber(s.headingTrueDeg))
    .filter((value): value is number => value !== null);
  if (!headings.length) return finiteNumber(fallbackSample?.headingTrueDeg);
  const vector = headings.reduce((acc, value) => {
    const rad = value * Math.PI / 180;
    return { x: acc.x + Math.sin(rad), y: acc.y + Math.cos(rad) };
  }, { x: 0, y: 0 });
  return ((Math.atan2(vector.x, vector.y) * 180 / Math.PI) + 360) % 360;
}
function sampleOnAnyRunway(sample: any) {
  if (!sample || typeof sample !== 'object') return false;
  const raw = sample.onAnyRunway ?? sample.simconnectOnAnyRunway ?? sample.onRunway ?? sample.isOnRunway;
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0.5;
  const text = String(raw ?? '').trim().toLowerCase();
  return text === 'true' || text === '1' || text === 'yes';
}
function simconnectOnAnyRunwayEvidence(samples: any[], touchdownIndex: number, fallbackSample: any) {
  const begin = touchdownIndex >= 0 ? Math.max(0, touchdownIndex - 4) : 0;
  const end = touchdownIndex >= 0 ? Math.min(samples.length, touchdownIndex + 5) : samples.length;
  const window = samples.slice(begin, end);
  const positive = window.filter(sampleOnAnyRunway);
  if (positive.length > 0) {
    return {
      detected: true,
      source: 'SIMCONNECT_ON_ANY_RUNWAY',
      samples: positive.length,
      windowSamples: window.length,
      at: positive[0]?.timestamp || fallbackSample?.timestamp || null
    };
  }
  const fallbackDetected = sampleOnAnyRunway(fallbackSample);
  return {
    detected: fallbackDetected,
    source: 'SIMCONNECT_ON_ANY_RUNWAY',
    samples: fallbackDetected ? 1 : 0,
    windowSamples: window.length || (fallbackSample ? 1 : 0),
    at: fallbackDetected ? (fallbackSample?.timestamp || null) : null
  };
}
function orientRunwayForLanding(runway: any, landingHeading: number | null) {
  const primaryHeading = ((Number(runway.headingDeg) % 360) + 360) % 360;
  const secondaryHeading = (primaryHeading + 180) % 360;
  const physicalRunwayId = normalizeRunwayEndId(runway.physicalRunwayId || runway.id);
  const [derivedPrimaryId, derivedSecondaryId] = String(physicalRunwayId || '').split('/').map(normalizeRunwayEndId);
  const primaryId = normalizeRunwayEndId(runway.primaryId) || derivedPrimaryId || null;
  const secondaryId = normalizeRunwayEndId(runway.secondaryId) || derivedSecondaryId || null;
  const useSecondary = landingHeading !== null
    && directionalHeadingDiff(landingHeading, secondaryHeading) < directionalHeadingDiff(landingHeading, primaryHeading);
  const landingEndId = useSecondary
    ? (secondaryId || primaryId || physicalRunwayId)
    : (primaryId || secondaryId || physicalRunwayId);
  return {
    ...runway,
    id: landingEndId || physicalRunwayId || null,
    physicalRunwayId: physicalRunwayId || [primaryId, secondaryId].filter(Boolean).join('/') || null,
    primaryId,
    secondaryId,
    headingDeg: useSecondary ? secondaryHeading : primaryHeading,
    oppositeEndId: useSecondary ? primaryId : secondaryId
  };
}
function bestRunwayForPoint(airport: any, lat: number, lon: number, heading?: number | null) {
  if (!airport?.runways?.length || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return airport.runways
    .map((rawRunway: any) => {
      const runway = orientRunwayForLanding(rawRunway, heading ?? null);
      const projection = projectToRunway(lat, lon, runway);
      const headingPenalty = axisHeadingDiff(heading ?? null, rawRunway.headingDeg) * 8;
      const outsidePenalty = projection.inside ? 0 : 800;
      const score = Math.abs(projection.lateralM) * 4
        + Math.max(0, Math.abs(projection.alongM) - Number(runway.lengthM) / 2)
        + headingPenalty
        + outsidePenalty;
      return { runway, projection, score };
    })
    .sort((a: any, b: any) => a.score - b.score)[0];
}
function resolveLandingRunway(sample: any, airport: any, landingHeading: number | null, onAnyRunwayEvidence: any) {
  if (!sample) return { runway: null, projection: null, source: 'NONE', confidence: 'LOW', simconnectOnAnyRunway: onAnyRunwayEvidence };
  const lat = Number(sample.latitude);
  const lon = Number(sample.longitude);
  const best = bestRunwayForPoint(airport, lat, lon, landingHeading);
  if (!best) {
    if (onAnyRunwayEvidence?.detected) {
      return {
        runway: null,
        projection: { inside: true, source: 'SIMCONNECT_ON_ANY_RUNWAY' },
        source: 'SIMCONNECT_ON_ANY_RUNWAY',
        confidence: 'MEDIUM',
        simconnectOnAnyRunway: onAnyRunwayEvidence
      };
    }
    return { runway: null, projection: null, source: 'NO_SIMCONNECT_RUNWAY_CATALOG', confidence: 'LOW', simconnectOnAnyRunway: onAnyRunwayEvidence };
  }
  const source = 'SIMCONNECT_FACILITY_RUNWAYS';
  const projection = { ...best.projection, source };
  if (!projection.inside && onAnyRunwayEvidence?.detected) {
    return {
      runway: { ...best.runway, source, confidence: 'HIGH', airport: airport?.icao },
      projection: { ...projection, geometryInside: false, inside: true, source: 'SIMCONNECT_ON_ANY_RUNWAY' },
      source: 'SIMCONNECT_ON_ANY_RUNWAY',
      confidence: 'MEDIUM',
      simconnectOnAnyRunway: onAnyRunwayEvidence,
      catalogProjection: projection
    };
  }
  return {
    runway: { ...best.runway, source, confidence: 'HIGH', airport: airport?.icao },
    projection,
    source,
    confidence: 'HIGH',
    simconnectOnAnyRunway: onAnyRunwayEvidence
  };
}
function telemetrySeries(samples: any[], maxPoints = 700) {
  if (!samples.length) return [];
  const firstMs = Date.parse(samples[0]?.timestamp || nowIso());
  const step = Math.max(1, Math.ceil(samples.length / maxPoints));
  return samples.filter((_, idx) => idx % step === 0 || idx === samples.length - 1).map((s, idx) => {
    const t = Date.parse(s.timestamp || '');
    return {
      index: idx,
      timestamp: s.timestamp || null,
      elapsedSec: Number.isFinite(t) && Number.isFinite(firstMs) ? Math.max(0, Math.round((t - firstMs) / 1000)) : idx,
      altitudeFt: round(Number(s.altitudeFt || 0), 1),
      groundSpeedKt: round(Number(s.groundSpeedKt || 0), 1),
      verticalSpeedFpm: round(Number(s.verticalSpeedFpm || 0), 0),
      onGround: Boolean(s.onGround),
      phase: String(s.phase || '')
    };
  });
}
function runwayTrackFor(samples: any[], runway: any, start: number, end: number) {
  if (!runway) return [];
  const begin = Math.max(0, start);
  const finish = Math.min(samples.length, end);
  const slice = samples.slice(begin, finish);
  const step = Math.max(1, Math.ceil(slice.length / 260));
  return slice.filter((_, idx) => idx % step === 0 || idx === slice.length - 1).map(s => {
    const lat = Number(s.latitude);
    const lon = Number(s.longitude);
    const projection = Number.isFinite(lat) && Number.isFinite(lon) ? projectToRunway(lat, lon, runway) : null;
    return {
      at: s.timestamp || null,
      alongM: projection?.alongM ?? null,
      lateralM: projection?.lateralM ?? null,
      inside: Boolean(projection?.inside),
      source: runway.source || 'RUNWAY_GEOMETRY',
      groundSpeedKt: round(Number(s.groundSpeedKt || 0), 1),
      altitudeFt: round(Number(s.altitudeFt || 0), 1)
    };
  }).filter(p => p.alongM !== null || p.lateralM !== null);
}
function excessiveDescentAccident(samples: any[]) {
  let worst = 0;
  let timestamp: string | null = null;
  for (const s of samples) {
    const vs = Number(s.verticalSpeedFpm || 0);
    if (Number.isFinite(vs) && vs <= -EXCESSIVE_DESCENT_ACCIDENT_FPM) {
      if (vs < worst) {
        worst = vs;
        timestamp = s.timestamp || null;
      }
    }
  }
  return { accident: worst <= -EXCESSIVE_DESCENT_ACCIDENT_FPM, worst: round(worst, 0), timestamp, thresholdFpm: -EXCESSIVE_DESCENT_ACCIDENT_FPM };
}
function offRunwayTaxiEvents(samples: any[], landingAirport: any) {
  let maxOffRunwayTaxiSpeed = 0;
  let over30Count = 0;
  let over80Count = 0;
  for (const s of samples) {
    const gs = Number(s.groundSpeedKt || 0);
    if (!s.onGround || gs < 30) continue;
    if (sampleOnAnyRunway(s)) continue;
    const phase = String(s.phase || '').toUpperCase();
    if (phase === 'TAKEOFF' || phase === 'LANDING') continue;
    const lat = Number(s.latitude);
    const lon = Number(s.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    let airport: any = null;
    if (landingAirport?.runways?.length) {
      const distanceNm = haversineNm({ lat, lon }, landingAirport);
      if (distanceNm <= 12) airport = landingAirport;
    }
    if (!airport?.runways?.length) continue;

    const best = bestRunwayForPoint(airport, lat, lon, finiteNumber(s.headingTrueDeg));
    if (best && !best.projection.inside) {
      maxOffRunwayTaxiSpeed = Math.max(maxOffRunwayTaxiSpeed, gs);
      if (gs > 30) over30Count += 1;
      if (gs > 80) over80Count += 1;
    }
  }
  return { maxOffRunwayTaxiSpeed: round(maxOffRunwayTaxiSpeed, 1), over30Count, over80Count };
}

function landingGearState(sample: any) {
  if (!sample) return { known: false, down: false, handle: null as number | null, totalPct: null as number | null };
  const pctRaw = finiteNumber(sample.gearTotalPctExtended ?? sample.gearPctExtended ?? sample.gearPercentExtended);
  const handle = finiteNumber(sample.gearHandlePosition ?? sample.gearHandle ?? sample.gearDown);
  let totalPct: number | null = null;
  if (pctRaw !== null) totalPct = pctRaw > 1 ? pctRaw / 100 : pctRaw;
  if (totalPct !== null) return { known: true, down: totalPct >= 0.9, handle, totalPct: round(totalPct, 3) };
  if (handle !== null) return { known: true, down: handle > 0.5, handle, totalPct: null };
  return { known: false, down: false, handle: null, totalPct: null };
}

function landingRule(fpm: number | null | undefined) {
  if (typeof fpm !== 'number' || !Number.isFinite(fpm)) return { name: 'Unknown', points: 0 };
  const normalized = fpm > 0 ? -fpm : fpm;
  return SCORING_RULES.landing.find(rule => normalized <= rule.fromFpm && normalized > rule.toFpm) || SCORING_RULES.landing[SCORING_RULES.landing.length - 1];
}
function flightLengthRule(hours: number) {
  return SCORING_RULES.flightLength.find(rule => hours < rule.maxHours) || SCORING_RULES.flightLength[SCORING_RULES.flightLength.length - 1];
}
function commonAircraftCode(value: unknown) {
  const normalized = normalizeAircraftCode(value);
  return knownAircraftCode(normalized);
}
function identityCode(identity: any, aircraftModels: any[] = []) {
  return resolveMsfsAircraftCode(identity || {}, aircraftModels);
}
function userTypeCodes(user: any, overlay: any) {
  const fromDb = (user?.typeRatings || []).map((r: any) => r?.aircraftModel?.code || r?.aircraftModel?.icaoType).filter(Boolean);
  return Array.from(new Set([...(overlay?.qualifications || []), ...fromDb].map(commonAircraftCode).filter(Boolean)));
}


function clampReviewScore(value: unknown) {
  const score = Math.round(Number(value ?? 0));
  if (!Number.isFinite(score)) return 0;
  return Math.max(0, Math.min(1000, score));
}

function reviewSecondsFromBody(body: any, fallbackSeconds = 0) {
  const explicitSeconds = Number(body?.adjustedFlightSeconds ?? body?.flightSeconds ?? body?.validFlightSeconds);
  if (Number.isFinite(explicitSeconds)) return Math.max(0, Math.round(explicitSeconds));
  const hoursValue = Number(body?.adjustedFlightHours ?? body?.flightHours);
  if (Number.isFinite(hoursValue)) return Math.max(0, Math.round(hoursValue * 3600));
  const minutesValue = Number(body?.adjustedFlightMinutes ?? body?.flightMinutes);
  if (Number.isFinite(minutesValue)) return Math.max(0, Math.round(minutesValue * 60));
  return Math.max(0, Math.round(Number(fallbackSeconds || 0)));
}

function normalizeReviewOutcome(value: unknown, noCredit: boolean) {
  const outcome = cleanKey(value || 'APPROVED');
  if (noCredit || outcome === 'NO_CREDIT') return 'NO_CREDIT';
  if (outcome === 'ACCIDENT') return 'ACCIDENT';
  if (outcome === 'REJECTED' || outcome === 'FAILED') return 'NO_CREDIT';
  return 'APPROVED';
}

class MonitoringStore {
  private data: MonitoringDb;
  constructor(private readonly filePath: string) {
    this.data = this.load();
    if (this.reconcileCompletedUploads()) this.save();
  }
  private load(): MonitoringDb {
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      parsed.dispatchAircraftAssignments = parsed.dispatchAircraftAssignments || {};
      parsed.dispatchUploadStates = parsed.dispatchUploadStates || {};
      return parsed;
    } catch {
      return { version: 2, userProfiles: {}, userLocations: {}, aircraftLocations: {}, sessions: {}, reports: {}, dispatchAircraftAssignments: {}, dispatchUploadStates: {} };
    }
  }
  private save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), 'utf8');
  }
  private reconcileCompletedUploads() {
    let changed = false;
    this.data.dispatchUploadStates = this.data.dispatchUploadStates || {};
    this.data.dispatchAircraftAssignments = this.data.dispatchAircraftAssignments || {};
    const endedStatuses = new Set(['ENDED', 'COMPLETED', 'UPLOADED']);
    for (const session of Object.values(this.data.sessions || {}) as any[]) {
      const status = cleanKey(session?.status || '');
      if (!endedStatuses.has(status) && !session?.uploadCompletedAt && cleanKey(session?.uploadState || '') !== 'UPLOADED') continue;
      const dispatchId = cleanKey(session?.dispatchId || session?.dispatch?.dbId || session?.dispatch?.id || '');
      const sessionId = String(session?.sessionId || '');
      const registration = cleanKey(session?.aircraftRegistration || session?.registration || '');
      const uploadedAt = session?.uploadCompletedAt || session?.endedAt || session?.updatedAt || nowIso();
      if (dispatchId) {
        const previous = this.data.dispatchUploadStates[dispatchId] || {};
        if (!previous.uploadedAt) changed = true;
        this.data.dispatchUploadStates[dispatchId] = {
          ...previous,
          dispatchId,
          sessionId: sessionId || previous.sessionId || null,
          registration: registration || previous.registration || null,
          uploadedAt,
          status: 'UPLOADED'
        };
        if (!session?.uploadCompletedAt || session?.uploadState !== 'UPLOADED') {
          session.uploadCompletedAt = uploadedAt;
          session.uploadState = 'UPLOADED';
          changed = true;
        }
      }

      const endedMs = Date.parse(uploadedAt || '');
      const assignmentEntries = Object.entries(this.data.dispatchAircraftAssignments) as [string, any][];
      for (const [assignmentKey, assignment] of assignmentEntries) {
        const assignmentDispatch = cleanKey(assignment?.dispatchId || assignmentKey);
        const assignmentSession = String(assignment?.sessionId || '');
        const assignmentRegistration = cleanKey(assignment?.registration || '');
        const assignmentMs = Date.parse(assignment?.updatedAt || assignment?.boundAt || '');
        const closeToUpload = !Number.isFinite(endedMs) || !Number.isFinite(assignmentMs) || assignmentMs <= endedMs + 30_000;
        if (closeToUpload && ((dispatchId && assignmentDispatch === dispatchId) || (sessionId && assignmentSession === sessionId))) {
          delete this.data.dispatchAircraftAssignments[assignmentKey];
          changed = true;
        } else if (closeToUpload && registration && assignmentRegistration === registration && assignmentSession === sessionId) {
          delete this.data.dispatchAircraftAssignments[assignmentKey];
          changed = true;
        }
      }

      if (registration) {
        const location = this.data.aircraftLocations?.[registration];
        if (location) {
          const locationDispatch = cleanKey(location.assignedDispatchId || location.reservedForDispatchId || location.dispatchId || '');
          const locationSession = String(location.sessionId || '');
          const locationMs = Date.parse(location.updatedAt || '');
          const closeToUpload = !Number.isFinite(endedMs) || !Number.isFinite(locationMs) || locationMs <= endedMs + 30_000;
          const belongsToEndedUpload = (dispatchId && locationDispatch === dispatchId) || (sessionId && locationSession === sessionId);
          if (closeToUpload && belongsToEndedUpload) {
            const finalIcao = cleanKey(session?.evaluation?.actualArr || session?.actualArr || session?.arr || location.icao || DEFAULT_HOME_AIRPORT);
            this.data.aircraftLocations[registration] = {
              ...location,
              icao: finalIcao,
              status: 'ON_GROUND',
              label: finalIcao,
              source: 'upload-reconciled',
              assignedDispatchId: null,
              reservedForDispatchId: null,
              dispatchId: null,
              reservedForUserId: null,
              uploadCompletedAt: uploadedAt,
              updatedAt: nowIso()
            };
            changed = true;
          }
        }
      }
    }
    if (changed) this.data.version = Math.max(2, Number(this.data.version || 1));
    return changed;
  }
  dispatchUploadState(dispatchId: string) { return (this.data.dispatchUploadStates || {})[cleanKey(dispatchId)]; }
  isDispatchUploadCompleted(dispatchId: string) { return Boolean(this.dispatchUploadState(dispatchId)?.uploadedAt); }
  markDispatchUploadCompleted(dispatchId: string, upload: any) {
    const key = cleanKey(dispatchId);
    if (!key) return null;
    this.data.dispatchUploadStates = this.data.dispatchUploadStates || {};
    const uploadedAt = upload?.uploadedAt || nowIso();
    this.data.dispatchUploadStates[key] = {
      ...(this.data.dispatchUploadStates[key] || {}),
      ...upload,
      dispatchId: key,
      uploadedAt,
      status: 'UPLOADED'
    };
    this.save();
    return this.data.dispatchUploadStates[key];
  }
  profile(userId: string, user?: any) {
    if (!this.data.userProfiles[userId]) {
      const rank = (user?.ranks || [])[0];
      this.data.userProfiles[userId] = {
        userId,
        rankCode: rank?.code || 'CADET',
        rankName: rank?.name || '学员',
        points: user?.stats?.score || 0,
        totalFlightSeconds: user?.stats?.validFlightSeconds || user?.stats?.totalFlightSeconds || 0,
        qualifications: userTypeCodes(user, null),
        updatedAt: nowIso()
      };
      this.save();
    }
    return this.data.userProfiles[userId];
  }
  setProfile(userId: string, patch: any) {
    const current = this.profile(userId);
    this.data.userProfiles[userId] = { ...current, ...patch, userId, updatedAt: nowIso() };
    this.save();
    return this.data.userProfiles[userId];
  }
  userLocation(userId: string) {
    if (!this.data.userLocations[userId]) {
      this.data.userLocations[userId] = { userId, icao: DEFAULT_HOME_AIRPORT, status: 'ON_GROUND', source: 'default', updatedAt: nowIso() };
      this.save();
    }
    return this.data.userLocations[userId];
  }
  setUserLocation(userId: string, loc: any) { this.data.userLocations[userId] = { ...this.userLocation(userId), ...loc, userId, updatedAt: nowIso() }; this.save(); return this.data.userLocations[userId]; }
  setAircraftLocation(registration: string, loc: any) { const key = cleanKey(registration); this.data.aircraftLocations[key] = { ...(this.data.aircraftLocations[key] || {}), ...loc, registration: key, updatedAt: nowIso() }; this.save(); return this.data.aircraftLocations[key]; }
  safeSetAircraftLocation(registration: string, loc: any, sessionId?: string) {
    const key = cleanKey(registration);
    const current = this.data.aircraftLocations[key];
    if (sessionId && current?.sessionId && current.sessionId !== sessionId && current.status === 'IN_FLIGHT') return current;
    return this.setAircraftLocation(key, loc);
  }
  dispatchAircraftAssignment(dispatchId: string) { return (this.data.dispatchAircraftAssignments || {})[cleanKey(dispatchId)]; }
  setDispatchAircraftAssignment(dispatchId: string, assignment: any) {
    const key = cleanKey(dispatchId);
    this.data.dispatchAircraftAssignments = this.data.dispatchAircraftAssignments || {};
    this.data.dispatchAircraftAssignments[key] = { ...(this.data.dispatchAircraftAssignments[key] || {}), ...assignment, dispatchId: key, updatedAt: nowIso() };
    this.save();
    return this.data.dispatchAircraftAssignments[key];
  }
  releaseDispatchAircraftAssignment(dispatchId: string, patch: any = {}, registrationHint = '') {
    const key = cleanKey(dispatchId);
    const hint = cleanKey(registrationHint || patch?.registration || '');
    const patchSessionId = String(patch?.sessionId || '');
    this.data.dispatchAircraftAssignments = this.data.dispatchAircraftAssignments || {};
    const registrations = new Set<string>();
    let releasedAssignment: any = null;

    for (const [assignmentKey, assignment] of Object.entries(this.data.dispatchAircraftAssignments) as [string, any][]) {
      const assignmentDispatch = cleanKey(assignment?.dispatchId || assignmentKey);
      const assignmentSession = String(assignment?.sessionId || '');
      if ((key && assignmentDispatch === key) || (patchSessionId && assignmentSession === patchSessionId)) {
        const registration = cleanKey(assignment?.registration || '');
        if (registration) registrations.add(registration);
        releasedAssignment = releasedAssignment || assignment;
        delete this.data.dispatchAircraftAssignments[assignmentKey];
      }
    }
    if (hint) registrations.add(hint);

    for (const [registration, location] of Object.entries(this.data.aircraftLocations || {}) as [string, any][]) {
      const boundDispatchId = cleanKey(location?.assignedDispatchId || location?.reservedForDispatchId || location?.dispatchId || '');
      const locationSessionId = String(location?.sessionId || '');
      if ((key && boundDispatchId === key) || (patchSessionId && locationSessionId === patchSessionId)) registrations.add(cleanKey(registration));
    }

    for (const registration of registrations) {
      if (!registration) continue;
      const current = this.data.aircraftLocations[registration] || {};
      const boundDispatchId = cleanKey(current.assignedDispatchId || current.reservedForDispatchId || current.dispatchId || '');
      const sameDispatch = Boolean(key) && boundDispatchId === key;
      const sameSession = Boolean(patchSessionId) && String(current.sessionId || '') === patchSessionId;
      const unbound = !boundDispatchId;
      if (!sameDispatch && !sameSession && !unbound && registration !== hint) continue;
      this.data.aircraftLocations[registration] = {
        ...current,
        ...patch,
        registration,
        status: patch.status || 'ON_GROUND',
        label: patch.label || patch.icao || current.icao || DEFAULT_HOME_AIRPORT,
        assignedDispatchId: null,
        reservedForDispatchId: null,
        dispatchId: null,
        reservedForUserId: null,
        uploadCompletedAt: patch.uploadCompletedAt || current.uploadCompletedAt || null,
        updatedAt: nowIso()
      };
    }
    this.save();
    return releasedAssignment;
  }
  abandonActiveSessionsForUser(userId: string, exceptSessionId?: string) {
    for (const session of Object.values(this.data.sessions) as any[]) {
      if (session.userId !== userId || session.sessionId === exceptSessionId || session.status !== 'ACTIVE') continue;
      session.status = 'ABANDONED';
      session.endedAt = session.endedAt || nowIso();
      session.abandonedReason = 'A newer monitoring session was started by the same pilot.';
      const reg = cleanKey(session.aircraftRegistration || '');
      if (reg && this.data.aircraftLocations[reg]?.sessionId === session.sessionId) {
        this.data.aircraftLocations[reg] = { ...this.data.aircraftLocations[reg], icao: cleanKey(session.dep || DEFAULT_HOME_AIRPORT), status: 'ON_GROUND', label: cleanKey(session.dep || DEFAULT_HOME_AIRPORT), source: 'stale-session-reset', updatedAt: nowIso() };
      }
    }
    this.save();
  }
  session(sessionId: string) { return this.data.sessions[sessionId]; }
  private isHiddenForUser(session: any, userId: string) {
    const hidden = Array.isArray(session?.hiddenForUserIds) ? session.hiddenForUserIds.map((id: unknown) => String(id)) : [];
    return hidden.includes(String(userId));
  }
  sessionsForUser(userId: string) { return Object.values(this.data.sessions).filter((s: any) => s.userId === userId && !this.isHiddenForUser(s, userId)).sort((a: any,b: any) => String(b.startedAt).localeCompare(String(a.startedAt))); }
  allSessions() { return Object.values(this.data.sessions).sort((a: any,b: any) => String(b.startedAt).localeCompare(String(a.startedAt))); }
  upsertSession(session: any) { this.data.sessions[session.sessionId] = { ...(this.data.sessions[session.sessionId] || {}), ...session, updatedAt: nowIso() }; this.save(); return this.data.sessions[session.sessionId]; }
  hideSessionForUser(sessionId: string, userId: string) {
    const session = this.session(sessionId);
    if (!session || session.userId !== userId) return null;
    const hidden = new Set(Array.isArray(session.hiddenForUserIds) ? session.hiddenForUserIds.map((id: unknown) => String(id)) : []);
    hidden.add(String(userId));
    session.hiddenForUserIds = Array.from(hidden);
    session.hiddenAt = session.hiddenAt || {};
    session.hiddenAt[String(userId)] = nowIso();
    session.updatedAt = nowIso();
    this.save();
    return session;
  }
  deleteSessionPermanently(sessionId: string) {
    const session = this.session(sessionId);
    if (!session) return null;
    delete this.data.sessions[sessionId];
    for (const [reportId, report] of Object.entries(this.data.reports || {}) as [string, any][]) {
      if (String(report?.sessionId || '') === sessionId) delete this.data.reports[reportId];
    }
    this.save();
    return session;
  }
  report(report: any) { const id = report.id || `rpt_${Date.now()}_${Math.random().toString(16).slice(2)}`; this.data.reports[id] = { id, ...report, createdAt: report.createdAt || nowIso() }; this.save(); return this.data.reports[id]; }
  reportsForSession(sessionId: string) { return Object.values(this.data.reports).filter((r: any) => r.sessionId === sessionId); }
  applyAdminReview(sessionId: string, input: any, adminUser: any) {
    const record = this.session(sessionId);
    if (!record) return null;
    const previousReview = record.adminReview || record.evaluation?.adminReview || {};
    const previousStatus = cleanKey(record.evaluation?.status || record.status || '');
    const wasAutoCredited = !previousReview.reviewedAt && !record.evaluation?.noCredit && !['ACCIDENT', 'FAILED', 'MANUAL_REVIEW'].includes(previousStatus);
    const previousAppliedScore = Number.isFinite(Number(previousReview.appliedScore)) ? Number(previousReview.appliedScore) : wasAutoCredited ? Math.max(0, Number(record.evaluation?.score || 0)) : 0;
    const previousAppliedSeconds = Number.isFinite(Number(previousReview.appliedFlightSeconds)) ? Number(previousReview.appliedFlightSeconds) : wasAutoCredited ? Math.max(0, Number(record.evaluation?.blockSeconds || 0)) : 0;
    const adjustedScore = clampReviewScore(input?.adjustedScore ?? input?.score ?? record.evaluation?.score ?? 0);
    const adjustedFlightSeconds = reviewSecondsFromBody(input, record.evaluation?.blockSeconds || 0);
    const outcome = normalizeReviewOutcome(input?.outcome, Boolean(input?.noCredit));
    const creditAllowed = outcome === 'APPROVED';
    const appliedScore = creditAllowed ? adjustedScore : 0;
    const appliedFlightSeconds = creditAllowed ? adjustedFlightSeconds : 0;
    const reviewedAt = nowIso();
    const note = String(input?.note || input?.reviewNote || '').trim();
    const reviewer = {
      id: adminUser?.id || null,
      callsign: adminUser?.callsign || null,
      displayName: adminUser?.profile?.displayName || null
    };
    const adminReview = {
      reviewedAt,
      reviewedBy: reviewer,
      outcome,
      note,
      adjustedScore,
      adjustedFlightSeconds,
      appliedScore,
      appliedFlightSeconds,
      previousAppliedScore,
      previousAppliedFlightSeconds: previousAppliedSeconds
    };
    const evaluation = {
      ...(record.evaluation || {}),
      score: adjustedScore,
      blockSeconds: adjustedFlightSeconds,
      noCredit: !creditAllowed,
      status: outcome === 'APPROVED' ? 'PASSED' : outcome === 'ACCIDENT' ? 'ACCIDENT' : 'FAILED',
      adminReview
    };
    const reviewedSession = this.upsertSession({
      ...record,
      evaluation,
      adminReview,
      reviewStatus: 'REVIEWED',
      reviewedAt,
      reviewedByAdminId: adminUser?.id || null
    });
    for (const report of Object.values(this.data.reports || {}) as any[]) {
      if (String(report.sessionId || '') !== String(sessionId)) continue;
      if (cleanKey(report.status || '') === 'PENDING') {
        report.status = 'REVIEWED';
        report.reviewedAt = reviewedAt;
        report.reviewedByAdminId = adminUser?.id || null;
        report.reviewerNote = note;
        report.outcome = outcome;
      }
    }
    if (record.userId) {
      const profile = this.profile(record.userId);
      this.setProfile(record.userId, {
        points: Math.max(0, Number(profile.points || 0) - previousAppliedScore + appliedScore),
        totalFlightSeconds: Math.max(0, Number(profile.totalFlightSeconds || 0) - previousAppliedSeconds + appliedFlightSeconds)
      });
    }
    this.save();
    return reviewedSession;
  }
  snapshot() { return this.data; }
}

function averageFinite(values: unknown[], digits = 2) {
  const finite = values.map(Number).filter(Number.isFinite);
  if (!finite.length) return null;
  return round(finite.reduce((sum, value) => sum + value, 0) / finite.length, digits);
}

function touchdownTransitionIndexes(samples: any[], firstAirborneIndex: number) {
  const minIndex = Math.max(1, firstAirborneIndex + 1);
  return samples
    .map((sample, idx) => ({ sample, idx }))
    .filter(({ sample, idx }) => idx >= minIndex && samples[idx - 1]?.onGround === false && sample?.onGround === true)
    .map(({ idx }) => idx);
}

function nextAirborneTransitionIndex(samples: any[], touchdownIndex: number) {
  for (let idx = touchdownIndex + 1; idx < samples.length; idx += 1) {
    if (samples[idx - 1]?.onGround === true && samples[idx]?.onGround === false) return idx;
  }
  return -1;
}

function evaluateFlight(payload: any, dispatch: any) {
  const samples = readJsonl(payload.samplesJsonl || payload.samples || payload.track || '');
  const events = readJsonl(payload.eventsJsonl || payload.events || '');
  const summary = payload.summary || {};
  const aircraft = payload.aircraft || {};
  const first = samples[0] || {};
  const last = samples[samples.length - 1] || {};
  const firstAirborneIndex = Math.max(0, samples.findIndex(s => s.onGround === false));
  const firstAirborne = samples[firstAirborneIndex] || first;
  const takeoffTransitionIndex = samples.findIndex((s, idx) => idx > 0 && samples[idx - 1]?.onGround === true && s.onGround === false);
  const touchdownIndexes = touchdownTransitionIndexes(samples, firstAirborneIndex);
  const firstTouchdownTransitionIndex = touchdownIndexes.length ? touchdownIndexes[0] : samples.findIndex((s, idx) => idx > 0 && samples[idx - 1]?.onGround === false && s.onGround === true);
  const finalTouchdownTransitionIndex = touchdownIndexes.length ? touchdownIndexes[touchdownIndexes.length - 1] : firstTouchdownTransitionIndex;
  const touchdownSample = payload.touchdown || (finalTouchdownTransitionIndex >= 0 ? samples[finalTouchdownTransitionIndex] : null);
  const beforeTouchdown = finalTouchdownTransitionIndex > 0 ? samples[finalTouchdownTransitionIndex - 1] : touchdownSample;
  const takeoffSample = takeoffTransitionIndex >= 0 ? samples[takeoffTransitionIndex] : firstAirborne;

  const touchdownEvents = touchdownIndexes.map((index, ordinal) => {
    const sample = samples[index] || {};
    const before = samples[index - 1] || sample;
    const nextAirborneIndex = nextAirborneTransitionIndex(samples, index);
    const isFinal = index === finalTouchdownTransitionIndex;
    const rateFpmRaw = Number(sample?.touchdownRateFpm ?? before?.verticalSpeedFpm ?? sample?.verticalSpeedFpm ?? NaN);
    const gForceRaw = Number(sample?.gForce ?? sample?.gForceG ?? NaN);
    const speedKtRaw = Number(sample?.groundSpeedKt ?? sample?.airspeedKt ?? NaN);
    const airport = airportForTouchdown(payload, sample || last);
    const heading = landingHeadingFor(samples, index, before || sample);
    const onAnyEvidence = simconnectOnAnyRunwayEvidence(samples, index, sample || before || last);
    const resolved = resolveLandingRunway(sample, airport, heading, onAnyEvidence);
    const runway = resolved.runway;
    const projection = resolved.projection;
    const inside = Boolean(projection?.inside);
    const runwayKnown = resolved.confidence === 'HIGH';
    const gear = landingGearState(sample || before);
    const accidentReasons: any[] = [];
    if (runwayKnown && !inside) {
      accidentReasons.push({ code: 'LANDING_OUTSIDE_RUNWAY', label: `第 ${ordinal + 1} 次接地点不在跑道范围内`, runway: runway?.id || null, projection });
    }
    if (gear.known && !gear.down) {
      accidentReasons.push({ code: 'LANDING_GEAR_NOT_DOWN', label: `第 ${ordinal + 1} 次接地时未放下起落架`, gear });
    }
    if (Number.isFinite(gForceRaw) && gForceRaw > 1.7) {
      accidentReasons.push({ code: 'TOUCHDOWN_OVERLOAD_OVER_1_7G', label: `第 ${ordinal + 1} 次接地过载超过 1.7G`, touchdownG: round(gForceRaw, 2), touchdownRateFpm: Number.isFinite(rateFpmRaw) ? round(rateFpmRaw, 0) : null });
    }
    return {
      ordinal: ordinal + 1,
      index,
      timestamp: sample?.timestamp || null,
      final: isFinal,
      touchAndGo: nextAirborneIndex > index && !isFinal,
      nextAirborneIndex: nextAirborneIndex > index ? nextAirborneIndex : null,
      nextAirborneAt: nextAirborneIndex > index ? (samples[nextAirborneIndex]?.timestamp || null) : null,
      rateFpm: Number.isFinite(rateFpmRaw) ? round(rateFpmRaw, 0) : null,
      gForce: Number.isFinite(gForceRaw) ? round(gForceRaw, 2) : null,
      speedKt: Number.isFinite(speedKtRaw) ? round(speedKtRaw, 1) : null,
      airport: airport?.icao || null,
      airportDistanceNm: airport ? round(airport.distanceNm, 2) : null,
      runway: inside ? (runway?.id || null) : null,
      nearestRunway: runway?.id || null,
      physicalRunway: runway?.physicalRunwayId || null,
      runwayGeometry: runway ? { ...runway } : null,
      landingHeadingDeg: heading !== null ? round(heading, 1) : null,
      runwayHeadingDeg: runway?.headingDeg ?? null,
      runwayLengthM: runway?.lengthM ?? null,
      runwayWidthM: runway?.widthM ?? null,
      runwaySource: resolved.source,
      runwayConfidence: resolved.confidence,
      runwayInside: inside,
      runwayGeometryInside: resolved.catalogProjection?.inside ?? (projection?.geometryInside ?? projection?.inside ?? null),
      runwayCatalogAvailable: Boolean(airport?.runways?.length),
      simconnectOnAnyRunway: resolved.simconnectOnAnyRunway || onAnyEvidence,
      runwayTouchdown: projection,
      gearAtTouchdown: gear,
      accident: accidentReasons.length > 0,
      accidentReasons
    };
  });

  const finalTouchdownEvent = touchdownEvents.length ? touchdownEvents[touchdownEvents.length - 1] : null;
  const touchdownAccidentFree = touchdownEvents.length > 0 && touchdownEvents.every(event => !event.accident);
  const touchAndGoDetected = touchdownEvents.some(event => event.touchAndGo) || touchdownEvents.length > 1;

  const startMs = Date.parse(firstAirborne.timestamp || first.timestamp || summary.startedAt || payload.startedAt || nowIso());
  const endMs = Date.parse((touchdownSample || last).timestamp || summary.endedAt || payload.endedAt || nowIso());
  const blockStartMs = Date.parse(summary.startedAt || payload.startedAt || first.timestamp || nowIso());
  const blockEndMs = Date.parse(summary.endedAt || payload.endedAt || last.timestamp || nowIso());
  const airborneHours = Math.max(0, (endMs - startMs) / 3_600_000);
  const blockSeconds = Math.max(0, Math.round((blockEndMs - blockStartMs) / 1000));

  const finalRateFpm = Number(payload.touchdownRateFpm ?? touchdownSample?.touchdownRateFpm ?? beforeTouchdown?.verticalSpeedFpm ?? touchdownSample?.verticalSpeedFpm ?? NaN);
  const finalTouchdownG = Number(payload.touchdownG ?? touchdownSample?.gForce ?? touchdownSample?.gForceG ?? NaN);
  const finalTouchdownSpeedKt = Number(payload.touchdownSpeedKt ?? touchdownSample?.groundSpeedKt ?? touchdownSample?.airspeedKt ?? NaN);
  const touchdownRateAverage = averageFinite(touchdownEvents.map(event => event.rateFpm), 0);
  const touchdownGAverage = averageFinite(touchdownEvents.map(event => event.gForce), 2);
  const touchdownRateFpm = touchAndGoDetected && touchdownAccidentFree && touchdownRateAverage !== null ? touchdownRateAverage : finalRateFpm;
  const touchdownG = touchAndGoDetected && touchdownAccidentFree && touchdownGAverage !== null ? touchdownGAverage : finalTouchdownG;
  const touchdownSpeedKt = Number.isFinite(finalTouchdownSpeedKt) ? finalTouchdownSpeedKt : Number(finalTouchdownEvent?.speedKt ?? NaN);

  const landingAirport = airportForTouchdown(payload, touchdownSample || last);
  const landingHeadingDeg = landingHeadingFor(samples, finalTouchdownTransitionIndex, beforeTouchdown || touchdownSample);
  const onAnyRunwayEvidence = simconnectOnAnyRunwayEvidence(samples, finalTouchdownTransitionIndex, touchdownSample || beforeTouchdown || last);
  const landingRunwayResolved = finalTouchdownEvent ? {
    runway: finalTouchdownEvent.runwayGeometry || null,
    projection: finalTouchdownEvent.runwayTouchdown,
    source: finalTouchdownEvent.runwaySource,
    confidence: finalTouchdownEvent.runwayConfidence,
    simconnectOnAnyRunway: finalTouchdownEvent.simconnectOnAnyRunway,
    catalogProjection: null as any
  } : resolveLandingRunway(touchdownSample, landingAirport, landingHeadingDeg, onAnyRunwayEvidence);
  const landingRunway = landingRunwayResolved.runway;
  const runwayTouchdown = landingRunwayResolved.projection;
  const runwayTrack = finalTouchdownTransitionIndex >= 0
    ? runwayTrackFor(samples, landingRunway, finalTouchdownTransitionIndex - 220, finalTouchdownTransitionIndex + 360)
    : runwayTrackFor(samples, landingRunway, Math.max(0, samples.length - 600), samples.length);

  const scoreItems: any[] = [];
  const add = (code: string, label: string, points: number, meta: any = {}) => scoreItems.push({ code, label, points, ...meta });
  const accidentReasons: any[] = [];

  add('STARTING_POINTS', '航班执飞基础分', SCORING_RULES.startingPoints);
  const plannedDepartureMs = Date.parse(dispatch?.plannedDepartureAt || dispatch?.plannedDeparture || '');
  const actualStartMs = Date.parse(payload.startedAt || summary.startedAt || first.timestamp || nowIso());
  let startDelayMinutes: number | null = null;
  if (Number.isFinite(plannedDepartureMs) && Number.isFinite(actualStartMs) && actualStartMs > plannedDepartureMs) {
    startDelayMinutes = Math.floor((actualStartMs - plannedDepartureMs) / 60_000);
    if (startDelayMinutes > DISPATCH_START_TIMEOUT_MINUTES) {
      accidentReasons.push({ code: 'START_DELAY_OVER_2H', label: '开始飞行超过计划起飞时间 2 小时，本次飞行无效', plannedDepartureAt: new Date(plannedDepartureMs).toISOString(), actualStartAt: new Date(actualStartMs).toISOString(), delayMinutes: startDelayMinutes });
    } else if (startDelayMinutes > 0) {
      const penalty = -Math.min(START_DELAY_MAX_PENALTY, Math.max(1, Math.ceil(startDelayMinutes / START_DELAY_PENALTY_STEP_MINUTES)) * 2);
      add('START_DELAY_WITHIN_2H', `延误 ${startDelayMinutes} 分钟开始飞行`, penalty, { delayMinutes: startDelayMinutes, plannedDepartureAt: new Date(plannedDepartureMs).toISOString(), actualStartAt: new Date(actualStartMs).toISOString() });
    }
  }
  if (samples.some(s => s.enginesRunning)) add('ENGINE_STARTED', '正常开车', SCORING_RULES.engineStarted);
  if (summary.engineShutdownConfirmed || last.enginesRunning === false) add('ENGINES_SHUTDOWN', '正常关车', SCORING_RULES.enginesShutdown);
  if (takeoffSample && Number(takeoffSample.flapsHandleIndex || 0) > 0) add('FLAPS_SET_BEFORE_TAKEOFF', '起飞襟翼设置正确', SCORING_RULES.flapsSetBeforeTakeoff);
  if (last && Number(last.flapsHandleIndex || 0) > 0) add('FLAPS_NOT_RETRACTED_BEFORE_PARKING', '停机后襟翼未收回', SCORING_RULES.flapsNotRetractedBeforeParking);

  const lenRule = flightLengthRule(airborneHours);
  add('FLIGHT_LENGTH', `飞行时长 ${lenRule.label}`, lenRule.points, { airborneHours: round(airborneHours, 2) });
  const lRule = landingRule(touchdownRateFpm);
  add(
    'LANDING',
    touchAndGoDetected && touchdownAccidentFree
      ? `触地复飞平均接地质量 - ${lRule.name}`
      : `接地质量 - ${lRule.name}`,
    lRule.points,
    {
      touchdownRateFpm: Number.isFinite(touchdownRateFpm) ? round(touchdownRateFpm, 0) : null,
      touchdownG: Number.isFinite(touchdownG) ? round(touchdownG, 2) : null,
      touchdownCount: touchdownEvents.length,
      touchAndGo: touchAndGoDetected,
      averagingApplied: Boolean(touchAndGoDetected && touchdownAccidentFree)
    }
  );

  const prepSeconds = Number(payload.preparationSeconds ?? NaN);
  if (Number.isFinite(prepSeconds) && prepSeconds >= SCORING_RULES.preparationTime.minSeconds && prepSeconds <= SCORING_RULES.preparationTime.maxSeconds) add('PREPARATION_TIME', '飞行准备时间正常', SCORING_RULES.preparationTime.points);
  const landingFuelKg = Number(payload.landingFuelKg ?? last.fuelKg ?? NaN);
  if (Number.isFinite(landingFuelKg) && landingFuelKg < SCORING_RULES.fuelLandingTooLittle.minKg) add('FUEL_TOO_LOW', '落地保留油量过低', SCORING_RULES.fuelLandingTooLittle.points);

  for (const event of touchdownEvents) {
    for (const reason of event.accidentReasons || []) accidentReasons.push(reason);
  }
  const landingInside = Boolean(landingRunwayResolved.projection?.inside);
  const landingRunwayKnown = landingRunwayResolved.confidence === 'HIGH';
  if (!touchdownEvents.length && landingRunwayKnown && !landingInside) {
    accidentReasons.push({ code: 'LANDING_OUTSIDE_RUNWAY', label: '降落接地点不在跑道范围内', runway: landingRunway?.id || null, projection: landingRunwayResolved.projection });
  }
  const gearAtTouchdown = landingGearState(touchdownSample || beforeTouchdown);
  if (!touchdownEvents.length && touchdownSample && gearAtTouchdown.known && !gearAtTouchdown.down) {
    accidentReasons.push({ code: 'LANDING_GEAR_NOT_DOWN', label: '降落时未放下起落架', gear: gearAtTouchdown });
  }

  const descentAccident = excessiveDescentAccident(samples);
  if (descentAccident.accident) {
    accidentReasons.push({ code: 'EXCESSIVE_DESCENT_RATE_OVER_6000', label: '下降率超过 6000 ft/min', worstVerticalSpeedFpm: descentAccident.worst, thresholdFpm: descentAccident.thresholdFpm, timestamp: descentAccident.timestamp });
  }

  if (!touchdownEvents.length && Number.isFinite(touchdownG) && touchdownG > 1.7) {
    accidentReasons.push({ code: 'TOUCHDOWN_OVERLOAD_OVER_1_7G', label: '接地过载超过 1.7G', touchdownG: round(touchdownG, 2), touchdownRateFpm: Number.isFinite(touchdownRateFpm) ? round(touchdownRateFpm, 0) : null });
  }

  const taxi = offRunwayTaxiEvents(samples, landingAirport);
  if (taxi.over30Count > 0) add('OFF_RUNWAY_TAXI_SPEED_OVER_30', '跑道外滑行速度超过 30 kt', -20, taxi);
  if (taxi.over80Count > 0) {
    accidentReasons.push({ code: 'OFF_RUNWAY_TAXI_SPEED_OVER_80', label: '跑道外滑行速度超过 80 kt', ...taxi });
  }

  const actualArr = landingAirport && landingAirport.distanceNm <= 30 ? landingAirport.icao : cleanKey(dispatch?.arr || dispatch?.dep || DEFAULT_HOME_AIRPORT);
  const actualDep = cleanKey(dispatch?.dep || DEFAULT_HOME_AIRPORT);
  if (dispatch?.arr && actualArr !== cleanKey(dispatch.arr)) {
    add('LANDED_AWAY_FROM_DESTINATION', '未到达计划目的地', 0, { planned: cleanKey(dispatch.arr), actual: actualArr, manualReview: true });
  }

  const rawScore = scoreItems.reduce((sum, item) => sum + Number(item.points || 0), 0);
  const accident = accidentReasons.length > 0;
  const score = accident ? 0 : rawScore;
  const autoReport = accident || scoreItems.some(item => item.manualReview) || (Number.isFinite(touchdownRateFpm) && touchdownRateFpm < -300) || (Number.isFinite(touchdownG) && touchdownG >= 1.5);
  const status = accident ? 'ACCIDENT' : score < 0 ? 'FAILED' : autoReport ? 'MANUAL_REVIEW' : 'PASSED';

  if (accident) {
    add('ACCIDENT_VOID_FLIGHT', '事故：本次签派作废，不计入积分和时长', -rawScore, { accidentReasons, noCredit: true });
  }

  return {
    status,
    score,
    scoreItems,
    accident,
    accidentReasons,
    noCredit: accident,
    startDelayMinutes,
    gearAtTouchdown,
    aircraft,
    samplesCount: samples.length,
    events,
    telemetrySeries: telemetrySeries(samples),
    blockSeconds,
    airborneSeconds: accident ? 0 : Math.round(airborneHours * 3600),
    touchdownCount: touchdownEvents.length,
    touchAndGo: touchAndGoDetected,
    touchdowns: touchdownEvents,
    touchdownAverages: {
      rateFpm: touchdownRateAverage,
      gForce: touchdownGAverage,
      appliedToScore: Boolean(touchAndGoDetected && touchdownAccidentFree)
    },
    touchdown: {
      rateFpm: Number.isFinite(touchdownRateFpm) ? round(touchdownRateFpm, 0) : null,
      gForce: Number.isFinite(touchdownG) ? round(touchdownG, 2) : null,
      speedKt: Number.isFinite(touchdownSpeedKt) ? round(touchdownSpeedKt, 1) : null,
      airport: actualArr,
      airportDistanceNm: landingAirport ? round(landingAirport.distanceNm, 2) : null,
      runway: landingInside ? (landingRunway?.id || null) : null,
      nearestRunway: landingRunway?.id || null,
      physicalRunway: landingRunway?.physicalRunwayId || null,
      landingHeadingDeg: landingHeadingDeg !== null ? round(landingHeadingDeg, 1) : null,
      runwayHeadingDeg: landingRunway?.headingDeg ?? null,
      runwayLengthM: landingRunway?.lengthM ?? null,
      runwayWidthM: landingRunway?.widthM ?? null,
      runwaySource: landingRunwayResolved.source,
      runwayConfidence: landingRunwayResolved.confidence,
      runwayInside: landingInside,
      runwayGeometryInside: landingRunwayResolved.catalogProjection?.inside ?? (runwayTouchdown?.geometryInside ?? runwayTouchdown?.inside ?? null),
      runwayCatalogAvailable: Boolean(landingAirport?.runways?.length),
      simconnectOnAnyRunway: landingRunwayResolved.simconnectOnAnyRunway || onAnyRunwayEvidence,
      runwayTouchdown,
      runwayTrack,
      touchdowns: touchdownEvents,
      touchdownCount: touchdownEvents.length,
      touchAndGo: touchAndGoDetected,
      averages: {
        rateFpm: touchdownRateAverage,
        gForce: touchdownGAverage,
        appliedToScore: Boolean(touchAndGoDetected && touchdownAccidentFree)
      }
    },
    taxi,
    actualArr,
    actualDep
  };
}

export function registerMonitoringProgramRoutes(app: Express, io: Server, deps: MonitoringRouteDeps) {
  const store = new MonitoringStore(DATA_PATH);

  const ACTIVE_AIRCRAFT_BINDING_DISPATCH_STATUSES = new Set(['BOOKED', 'DISPATCHED', 'ENROUTE']);

  async function listDispatches() {
    try { return await deps.coreDb.listDispatches(); } catch { return []; }
  }

  function dispatchBindingKeys(dispatch: any): string[] {
    return Array.from(new Set([
      dispatch?.dbId,
      dispatch?.id,
      dispatch?.legacyId,
      dispatch?.dispatchId,
      dispatch?.callsign,
      dispatch?.flightNumber
    ].map(value => cleanKey(value)).filter(Boolean)));
  }

  async function activeAircraftBindingKeys(): Promise<Set<string>> {
    const keys = new Set<string>();
    const dispatches = await listDispatches();
    for (const dispatch of dispatches as any[]) {
      const status = cleanKey(dispatch?.status || '');
      if (!ACTIVE_AIRCRAFT_BINDING_DISPATCH_STATUSES.has(status)) continue;
      for (const key of dispatchBindingKeys(dispatch)) {
        if (!store.isDispatchUploadCompleted(key)) keys.add(key);
      }
    }
    return keys;
  }

  function isActiveAircraftBindingKey(dispatchId: string, activeKeys: Set<string>): boolean {
    const key = cleanKey(dispatchId || '');
    return Boolean(key && activeKeys.has(key) && !store.isDispatchUploadCompleted(key));
  }

  function reconcileInactiveAircraftBindings(activeKeys: Set<string>) {
    const staleDispatchIds = new Set<string>();
    const snapshot = store.snapshot();
    for (const [assignmentKey, assignment] of Object.entries(snapshot.dispatchAircraftAssignments || {}) as [string, any][]) {
      const dispatchId = cleanKey(assignment?.dispatchId || assignment?.dispatchKey || assignmentKey);
      if (dispatchId && !isActiveAircraftBindingKey(dispatchId, activeKeys)) staleDispatchIds.add(dispatchId);
    }
    for (const location of Object.values(snapshot.aircraftLocations || {}) as any[]) {
      const dispatchId = cleanKey(location?.assignedDispatchId || location?.reservedForDispatchId || location?.dispatchId || '');
      const status = cleanKey(location?.status || 'ON_GROUND');
      if (dispatchId && status !== 'IN_FLIGHT' && !isActiveAircraftBindingKey(dispatchId, activeKeys)) staleDispatchIds.add(dispatchId);
    }
    for (const dispatchId of staleDispatchIds) {
      store.releaseDispatchAircraftAssignment(dispatchId, { status: 'ON_GROUND' });
    }
  }

  async function findDispatch(id: string) {
    const dispatches = await listDispatches();
    const key = cleanKey(id);
    return (dispatches as any[]).find(d => cleanKey(d.dbId || d.id) === key || cleanKey(d.id) === key || cleanKey(d.callsign) === key || cleanKey(d.flightNumber) === key);
  }

  async function listFleetAircraft() {
    try { return await deps.coreDb.listFleetAircraft(); } catch { return []; }
  }

  async function listAircraftModels() {
    try { return await deps.coreDb.listAircraftModels(); } catch { return []; }
  }

  async function aircraftModelForCode(code: string, embeddedModel?: any) {
    const normalized = commonAircraftCode(code || embeddedModel?.code || embeddedModel?.icaoType || '');
    if (embeddedModel && commonAircraftCode(embeddedModel.code || embeddedModel.icaoType) === normalized) return embeddedModel;
    const models = await listAircraftModels() as any[];
    return models.find((model: any) => commonAircraftCode(model.code || model.icaoType) === normalized) || embeddedModel || { code: normalized, icaoType: normalized };
  }

  function aircraftLocationFor(registration: string) {
    const key = cleanKey(registration);
    const current = store.snapshot().aircraftLocations[key];
    if (current) return current;
    return { registration: key, icao: DEFAULT_HOME_AIRPORT, status: 'ON_GROUND', source: 'default' };
  }

  function assignmentForRegistration(registration: string, currentDispatchKey = '', activeKeys: Set<string> = new Set()) {
    const reg = cleanKey(registration);
    const current = cleanKey(currentDispatchKey || '');
    const assignments = Object.values(store.snapshot().dispatchAircraftAssignments || {}) as any[];
    return assignments.find((assignment: any) => {
      if (cleanKey(assignment?.registration) !== reg) return false;
      const assignmentDispatch = cleanKey(assignment?.dispatchId || assignment?.dispatchKey || '');
      if (current && assignmentDispatch === current) return false;
      return isActiveAircraftBindingKey(assignmentDispatch, activeKeys);
    }) || null;
  }

  function isAircraftBoundToOtherDispatch(registration: string, currentDispatchKey = '', activeKeys: Set<string> = new Set()) {
    const reg = cleanKey(registration);
    const current = cleanKey(currentDispatchKey || '');
    const location = aircraftLocationFor(reg);
    const locDispatch = cleanKey(location?.assignedDispatchId || location?.reservedForDispatchId || location?.dispatchId || '');
    const locationSession = location?.sessionId ? store.session(String(location.sessionId)) : null;
    const sessionStillActive = Boolean(locationSession && !locationSession.uploadCompletedAt && !['ENDED', 'COMPLETED', 'UPLOADED', 'CANCELLED', 'CANCELED', 'ABANDONED'].includes(cleanKey(locationSession.status || locationSession.uploadState || '')));
    if (locDispatch && (!current || locDispatch !== current) && isActiveAircraftBindingKey(locDispatch, activeKeys)) return true;
    if (assignmentForRegistration(reg, current, activeKeys)) return true;
    const status = cleanKey(location?.status || 'ON_GROUND');
    if (status === 'IN_FLIGHT') return sessionStillActive || !locDispatch || isActiveAircraftBindingKey(locDispatch, activeKeys);
    // “正在值机/RESERVED” 只能由仍处于 BOOKED/DISPATCHED/ENROUTE 的签派绑定产生；
    // 如果对应签派已取消、过期、完成或上传完毕，就不能继续占用飞机。
    return false;
  }

  async function aircraftCandidatesForType(aircraftType: string, currentDispatchKey = '') {
    const type = commonAircraftCode(aircraftType);
    const activeKeys = await activeAircraftBindingKeys();
    reconcileInactiveAircraftBindings(activeKeys);
    const fleet = await listFleetAircraft() as any[];
    return fleet
      .map((aircraft: any) => {
        const registration = cleanKey(aircraft.registration);
        const modelCode = commonAircraftCode(aircraft.aircraftModel?.code || aircraft.aircraftModelCode || aircraft.modelCode || aircraft.icaoType || aircraft.type);
        const location = aircraftLocationFor(registration);
        return { ...aircraft, registration, modelCode, location };
      })
      .filter((aircraft: any) => !type || aircraft.modelCode === type)
      .filter((aircraft: any) => String(aircraft.status || 'ACTIVE').toUpperCase() !== 'RETIRED')
      .filter((aircraft: any) => !isAircraftBoundToOtherDispatch(aircraft.registration, currentDispatchKey, activeKeys))
      .sort((a: any, b: any) => a.registration.localeCompare(b.registration));
  }

  async function findAvailableAircraftAt(depIcao: string, aircraftType: string, preferredRegistration?: string, currentDispatchKey = '') {
    const dep = cleanKey(depIcao);
    const preferred = cleanKey(preferredRegistration || '');
    const candidates = (await aircraftCandidatesForType(aircraftType, currentDispatchKey))
      .filter((aircraft: any) => !preferred || aircraft.registration === preferred)
      .filter((aircraft: any) => cleanKey(aircraft.location?.icao) === dep)
      .filter((aircraft: any) => !['IN_FLIGHT'].includes(cleanKey(aircraft.location?.status || 'ON_GROUND')));
    return candidates[0] || null;
  }

  async function findDispatchableAircraftForSchedule(aircraftType: string, preferredRegistration?: string, currentDispatchKey = '') {
    const preferred = cleanKey(preferredRegistration || '');
    const candidates = (await aircraftCandidatesForType(aircraftType, currentDispatchKey))
      .filter((aircraft: any) => !preferred || aircraft.registration === preferred)
      .filter((aircraft: any) => cleanKey(aircraft.location?.status || 'ON_GROUND') !== 'IN_FLIGHT');
    return candidates[0] || null;
  }


  function assignmentDispatchKey(dispatch: any) {
    return cleanKey(dispatch?.dbId || dispatch?.id || dispatch?.legacyId || dispatch?.callsign || dispatch?.flightNumber);
  }

  function allowedAircraftTypesForSchedule(schedule: any): string[] {
    const raw = [
      ...(Array.isArray(schedule?.allowedAircraftTypes) ? schedule.allowedAircraftTypes : []),
      ...(Array.isArray(schedule?.allowedAircraftModels) ? schedule.allowedAircraftModels.map((entry: any) => entry?.aircraftModel?.code || entry?.aircraftModel?.icaoType || entry?.code) : []),
      ...(Array.isArray(schedule?.dispatches?.[0]?.allowedAircraftTypes) ? schedule.dispatches[0].allowedAircraftTypes : []),
      schedule?.aircraftType,
      schedule?.aircraftModel?.code,
      schedule?.dispatches?.[0]?.aircraftType
    ];
    return Array.from(new Set(raw.map(commonAircraftCode).filter(Boolean)));
  }

  function requestedAircraftTypeForSchedule(schedule: any, requested: unknown): { aircraftType?: string; error?: string; allowed: string[] } {
    const allowed = allowedAircraftTypesForSchedule(schedule);
    const aircraftType = commonAircraftCode(requested);
    if (!aircraftType) {
      if (allowed.length === 1) return { aircraftType: allowed[0], allowed };
      return { allowed, error: allowed.length > 1 ? `该排班支持多个机型，请先选择机型：${allowed.join(' / ')}` : '该排班没有配置可用机型。' };
    }
    if (allowed.length && !allowed.includes(aircraftType)) return { allowed, error: `机型 ${aircraftType} 不在该班次允许机型列表内：${allowed.join(' / ')}` };
    return { aircraftType, allowed };
  }

  function assertUserAtDeparture(session: any, depIcao: string): string | null {
    const dep = cleanKey(depIcao);
    const location = store.userLocation(session.user.id);
    if (cleanKey(location?.status || 'ON_GROUND') === 'IN_FLIGHT') return '你当前状态为飞行中，不能领取或申请新的签派。';
    const userIcao = cleanKey(location?.icao || DEFAULT_HOME_AIRPORT);
    if (dep && userIcao !== dep) return `你当前位于 ${userIcao || DEFAULT_HOME_AIRPORT}，不在本次起飞机场 ${dep}，不能领取或申请该签派。请先在个人档案的位置系统 Jumpseat 到起飞机场，或完成上一段飞行后再领取。`;
    return null;
  }

  function parseAutoRequestDate(value: unknown): Date | null {
    if (!value) return null;
    const text = String(value).trim();
    const date = new Date(text);
    return Number.isFinite(date.getTime()) ? date : null;
  }

  app.get('/api/v1/monitoring/rules', (_req, res) => res.json({ ok: true, homeAirport: DEFAULT_HOME_AIRPORT, rules: SCORING_RULES, airports: AIRPORTS }));



  app.post('/api/v1/monitoring/flight-schedules/:id/select', async (req, res) => {
    const session = await deps.getRequiredUser(req, res, true);
    if (!session) return;
    let schedules: any[] = [];
    try { schedules = await deps.coreDb.listFlightSchedules({ view: String(req.query?.view || ''), date: String(req.body?.plannedDepartureAt || '') }); } catch { schedules = []; }
    const key = cleanKey(req.params.id);
    const schedule = schedules.find(s => cleanKey(s.id) === key || cleanKey(s.baseScheduleId) === key || cleanKey(s.occurrenceKey) === key);
    if (!schedule) { res.status(404).json({ error: '排班不存在或暂不可领取。' }); return; }
    const locationError = assertUserAtDeparture(session, schedule.dep);
    if (locationError) { res.status(409).json({ error: locationError, dep: cleanKey(schedule.dep), location: store.userLocation(session.user.id) }); return; }
    const aircraftChoice = requestedAircraftTypeForSchedule(schedule, req.body?.aircraftType);
    if (aircraftChoice.error || !aircraftChoice.aircraftType) { res.status(400).json({ error: aircraftChoice.error || '请选择机型。', allowedAircraftTypes: aircraftChoice.allowed }); return; }
    const aircraftType = aircraftChoice.aircraftType;
    const overlay = store.profile(session.user.id, session.user);
    const qualifiedCodes = userTypeCodes(session.user, overlay);
    if (!qualifiedCodes.length || !qualifiedCodes.includes(aircraftType)) {
      res.status(403).json({ error: `当前账号没有 ${aircraftType || '该机型'} 资质，不能领取该排班。请联系管理员设置机型资质。`, qualifiedCodes });
      return;
    }

    const availableAircraft = await findAvailableAircraftAt(schedule.dep, aircraftType, String(req.body?.aircraftRegistration || req.body?.registration || ''));
    if (!availableAircraft) {
      res.status(409).json({
        error: `出发地 ${cleanKey(schedule.dep || '')} 没有可用的 ${aircraftType || '该机型'} 飞机，不能领取该签派。请等待飞机调机、选择其他出发地，或联系管理员调整飞机位置。`,
        dep: cleanKey(schedule.dep || ''),
        aircraftType
      });
      return;
    }

    const dispatch = await deps.coreDb.selectFlightSchedule(req.params.id, session.user.id, {
      occurrenceKey: String(req.body?.occurrenceKey || ''),
      plannedDepartureAt: String(req.body?.plannedDepartureAt || ''),
      plannedArrivalAt: String(req.body?.plannedArrivalAt || ''),
      aircraftType
    });

    const dispatchKey = assignmentDispatchKey(dispatch);
    const assignment = store.setDispatchAircraftAssignment(dispatchKey, {
      registration: availableAircraft.registration,
      dep: cleanKey(schedule.dep || ''),
      aircraftType,
      source: 'schedule-claim',
      boundAt: nowIso(),
      sessionId: null,
      uploadCompletedAt: null
    });
    store.setAircraftLocation(availableAircraft.registration, {
      icao: cleanKey(schedule.dep || ''),
      status: 'RESERVED',
      label: '正在值机',
      source: 'schedule-claim',
      assignedDispatchId: dispatchKey,
      reservedForDispatchId: dispatchKey,
      dispatchId: dispatchKey,
      userId: session.user.id
    });
    const enrichedDispatch = { ...(dispatch as any), assignedAircraftRegistration: availableAircraft.registration, aircraftRegistration: availableAircraft.registration, monitoringAssignment: assignment };
    io.emit('dispatch:update', enrichedDispatch);
    res.json({ ok: true, dispatch: enrichedDispatch, assignedAircraftRegistration: availableAircraft.registration, message: `已领取排班，将使用 ${availableAircraft.registration} 执飞。` });
  });

  app.post('/api/v1/monitoring/flight-schedules/:id/request-positioning', async (req, res) => {
    const session = await deps.getRequiredUser(req, res, true);
    if (!session) return;
    let schedules: any[] = [];
    try { schedules = await deps.coreDb.listFlightSchedules({ view: String(req.query?.view || ''), date: String(req.body?.plannedDepartureAt || '') }); } catch { schedules = []; }
    const key = cleanKey(req.params.id);
    const schedule = schedules.find(s => cleanKey(s.id) === key || cleanKey(s.baseScheduleId) === key || cleanKey(s.occurrenceKey) === key);
    if (!schedule) { res.status(404).json({ error: '排班不存在或暂不可领取。' }); return; }
    const locationError = assertUserAtDeparture(session, schedule.dep);
    if (locationError) { res.status(409).json({ error: locationError, dep: cleanKey(schedule.dep), location: store.userLocation(session.user.id) }); return; }
    const aircraftChoice = requestedAircraftTypeForSchedule(schedule, req.body?.aircraftType);
    if (aircraftChoice.error || !aircraftChoice.aircraftType) { res.status(400).json({ error: aircraftChoice.error || '请选择机型。', allowedAircraftTypes: aircraftChoice.allowed }); return; }
    const aircraftType = aircraftChoice.aircraftType;
    const overlay = store.profile(session.user.id, session.user);
    const qualifiedCodes = userTypeCodes(session.user, overlay);
    if (!qualifiedCodes.length || !qualifiedCodes.includes(aircraftType)) {
      res.status(403).json({ error: `当前账号没有 ${aircraftType || '该机型'} 资质，不能申请调度。`, qualifiedCodes });
      return;
    }

    const candidate = await findDispatchableAircraftForSchedule(aircraftType, String(req.body?.aircraftRegistration || req.body?.registration || ''));
    if (!candidate) {
      res.status(409).json({ error: `没有未绑定签派且可调度的 ${aircraftType || '该机型'} 飞机。`, aircraftType });
      return;
    }

    const dispatch = await deps.coreDb.selectFlightSchedule(req.params.id, session.user.id, {
      occurrenceKey: String(req.body?.occurrenceKey || ''),
      plannedDepartureAt: String(req.body?.plannedDepartureAt || ''),
      plannedArrivalAt: String(req.body?.plannedArrivalAt || ''),
      aircraftType
    });
    const dispatchKey = assignmentDispatchKey(dispatch);
    const assignment = store.setDispatchAircraftAssignment(dispatchKey, {
      registration: candidate.registration,
      dep: cleanKey(schedule.dep || ''),
      fromIcao: cleanKey(candidate.location?.icao || DEFAULT_HOME_AIRPORT),
      aircraftType,
      requiresPositioning: true,
      source: 'player-positioning-request',
      boundAt: nowIso(),
      sessionId: null,
      uploadCompletedAt: null
    });
    store.setAircraftLocation(candidate.registration, {
      icao: cleanKey(schedule.dep || ''),
      status: 'RESERVED',
      label: '正在值机',
      source: 'player-positioning-request',
      assignedDispatchId: dispatchKey,
      reservedForDispatchId: dispatchKey,
      dispatchId: dispatchKey,
      userId: session.user.id,
      positioningFromIcao: cleanKey(candidate.location?.icao || DEFAULT_HOME_AIRPORT)
    });
    const enrichedDispatch = { ...(dispatch as any), assignedAircraftRegistration: candidate.registration, aircraftRegistration: candidate.registration, monitoringAssignment: assignment };
    io.emit('dispatch:update', enrichedDispatch);
    res.json({ ok: true, dispatch: enrichedDispatch, assignedAircraftRegistration: candidate.registration, message: `已为你申请调度 ${candidate.registration} 到 ${cleanKey(schedule.dep || '')}，该飞机已进入“正在值机”并绑定本次签派。` });
  });

  app.post('/api/v1/monitoring/dispatches/auto-request', async (req, res) => {
    const session = await deps.getRequiredUser(req, res, true);
    if (!session) return;
    const dep = cleanKey(req.body?.dep);
    const arr = cleanKey(req.body?.arr);
    if (!validIcao(dep) || !validIcao(arr)) { res.status(400).json({ error: '自动申请需要填写有效的起飞机场和到达机场 ICAO。' }); return; }
    const rawType = String(req.body?.aircraftType || '').trim().toUpperCase();
    if (!rawType || /[,，、;；\s]/.test(rawType)) { res.status(400).json({ error: '自动申请仅限一种机型，请只填写一个机型代码。' }); return; }
    const aircraftType = commonAircraftCode(rawType);
    if (!aircraftType) { res.status(400).json({ error: '机型代码无效。' }); return; }
    const plannedDepartureAt = parseAutoRequestDate(req.body?.plannedDepartureAt);
    if (!plannedDepartureAt) { res.status(400).json({ error: '自动申请需要填写预计起飞时间。' }); return; }
    const now = Date.now();
    const latest = now + 2 * 60 * 60 * 1000;
    if (plannedDepartureAt.getTime() < now) { res.status(400).json({ error: '预计起飞时间不能早于当前申请时刻。' }); return; }
    if (plannedDepartureAt.getTime() > latest) { res.status(400).json({ error: '预计起飞时间必须在当前申请时刻起两小时内。' }); return; }
    const plannedArrivalAt = parseAutoRequestDate(req.body?.plannedArrivalAt) || new Date(plannedDepartureAt.getTime() + 90 * 60_000);
    if (plannedArrivalAt.getTime() <= plannedDepartureAt.getTime()) { res.status(400).json({ error: '预计进港时间必须晚于预计起飞时间。' }); return; }
    const locationError = assertUserAtDeparture(session, dep);
    if (locationError) { res.status(409).json({ error: locationError, dep, location: store.userLocation(session.user.id) }); return; }
    const overlay = store.profile(session.user.id, session.user);
    const qualifiedCodes = userTypeCodes(session.user, overlay);
    if (!qualifiedCodes.length || !qualifiedCodes.includes(aircraftType)) { res.status(403).json({ error: `当前账号没有 ${aircraftType} 资质，不能自动申请该机型签派。`, qualifiedCodes }); return; }

    const preferredRegistration = String(req.body?.aircraftRegistration || req.body?.registration || '');
    const availableAtDep = await findAvailableAircraftAt(dep, aircraftType, preferredRegistration);
    const dispatchable = availableAtDep || await findDispatchableAircraftForSchedule(aircraftType, preferredRegistration);
    if (!dispatchable) { res.status(409).json({ error: `没有位于 ${dep} 或可调度到 ${dep} 的空闲 ${aircraftType} 飞机。`, dep, aircraftType }); return; }

    const flightNumber = cleanKey(req.body?.flightNumber || req.body?.callsign || `SKY${String(Date.now()).slice(-5)}`);
    const routeText = String(req.body?.routeText || 'DCT').trim().toUpperCase() || 'DCT';
    const created = await deps.coreDb.createFlightSchedule({
      scheduleType: 'ONE_TIME',
      flightNumber,
      dep,
      arr,
      aircraftType,
      aircraftTypes: [aircraftType],
      routeText,
      plannedDepartureAt: plannedDepartureAt.toISOString(),
      plannedArrivalAt: plannedArrivalAt.toISOString(),
      cancelAfterMinutes: Number(req.body?.cancelAfterMinutes || 120),
      remarks: String(req.body?.remarks || '玩家自动申请单次签派').trim()
    });
    const createdSchedule = (created as any)?.schedules?.[0] || (created as any)?.schedule;
    if (!createdSchedule?.id) { res.status(500).json({ error: '自动申请已创建排班但无法定位排班 ID，请联系管理员检查数据库。' }); return; }
    const dispatch = await deps.coreDb.selectFlightSchedule(createdSchedule.id, session.user.id, {
      occurrenceKey: createdSchedule.id,
      plannedDepartureAt: plannedDepartureAt.toISOString(),
      plannedArrivalAt: plannedArrivalAt.toISOString(),
      aircraftType
    });
    const dispatchKey = assignmentDispatchKey(dispatch);
    const needsPositioning = cleanKey(dispatchable.location?.icao) !== dep;
    const assignment = store.setDispatchAircraftAssignment(dispatchKey, {
      registration: dispatchable.registration,
      dep,
      fromIcao: cleanKey(dispatchable.location?.icao || DEFAULT_HOME_AIRPORT),
      aircraftType,
      requiresPositioning: needsPositioning,
      source: needsPositioning ? 'player-auto-positioning-request' : 'player-auto-request',
      boundAt: nowIso(),
      sessionId: null,
      uploadCompletedAt: null
    });
    store.setAircraftLocation(dispatchable.registration, {
      icao: dep,
      status: 'RESERVED',
      label: '正在值机',
      source: needsPositioning ? 'player-auto-positioning-request' : 'player-auto-request',
      assignedDispatchId: dispatchKey,
      reservedForDispatchId: dispatchKey,
      dispatchId: dispatchKey,
      userId: session.user.id,
      positioningFromIcao: needsPositioning ? cleanKey(dispatchable.location?.icao || DEFAULT_HOME_AIRPORT) : null
    });
    const enrichedDispatch = { ...(dispatch as any), assignedAircraftRegistration: dispatchable.registration, aircraftRegistration: dispatchable.registration, monitoringAssignment: assignment };
    io.emit('dispatch:update', enrichedDispatch);
    res.status(201).json({ ok: true, dispatch: enrichedDispatch, assignedAircraftRegistration: dispatchable.registration, positioned: needsPositioning, message: needsPositioning ? `已自动创建并领取单次签派，同时调度 ${dispatchable.registration} 到 ${dep}。` : `已自动创建并领取单次签派，将使用 ${dispatchable.registration} 执飞。` });
  });

  app.get('/api/v1/monitoring/client/dispatches', async (req, res) => {
    const session = await deps.getRequiredUser(req, res, true);
    if (!session) return;
    const overlay = store.profile(session.user.id, session.user);
    const qualifiedCodes = userTypeCodes(session.user, overlay);
    const dispatches = (await listDispatches() as any[])
      .filter(d => !d.userId || d.userId === session.user.id)
      .filter(d => ['BOOKED','DISPATCHED','PUBLISHED','ENROUTE'].includes(String(d.status || 'PUBLISHED')))
      .filter(d => !store.isDispatchUploadCompleted(assignmentDispatchKey(d)))
      .map(d => {
        const aircraftType = commonAircraftCode(d.aircraftType || d.aircraftModel?.code);
        const assignment = store.dispatchAircraftAssignment(assignmentDispatchKey(d));
        return { ...d, aircraftType, assignedAircraftRegistration: assignment?.registration || d.assignedAircraftRegistration || d.aircraftRegistration || null, monitoringAssignment: assignment || null, qualified: qualifiedCodes.length === 0 || qualifiedCodes.includes(aircraftType), qualifiedCodes };
      });
    res.json({ ok: true, dispatches, profile: overlay, location: store.userLocation(session.user.id) });
  });

  app.post(['/api/v1/monitoring/client/start', '/api/v1/monitoring/start'], async (req, res) => {
    const session = await deps.getRequiredUser(req, res, true);
    if (!session) return;
    const dispatch = await findDispatch(req.body?.dispatchId || req.body?.dispatch?.id || req.body?.callsign);
    if (!dispatch) { res.status(404).json({ error: '找不到该签派，请先在网页领取排班。' }); return; }
    const overlay = store.profile(session.user.id, session.user);
    const dispatchType = commonAircraftCode(dispatch.aircraftType || dispatch.aircraftModel?.code);
    const aircraftModels = await listAircraftModels() as any[];
    const msfsIdentity = req.body?.aircraftIdentity || req.body?.aircraft || {};
    const msfsType = identityCode(msfsIdentity, aircraftModels);
    const dispatchModel = await aircraftModelForCode(dispatchType, dispatch.aircraftModel);
    const allowedTypes = userTypeCodes(session.user, overlay);
    if (allowedTypes.length > 0 && !allowedTypes.includes(dispatchType)) { res.status(403).json({ error: `当前账号没有 ${dispatchType} 机型资质，不能执行该签派。` }); return; }
    if (dispatchType && msfsType && !aircraftModelMatchesMsfs(dispatchModel, msfsIdentity)) { res.status(400).json({ error: buildAircraftMismatchMessage(dispatchModel, msfsIdentity, msfsType) }); return; }

    const dispatchKey = assignmentDispatchKey(dispatch);
    if (store.isDispatchUploadCompleted(dispatchKey)) { res.status(409).json({ error: '该签派已经 End & Upload，不能再次开始。' }); return; }
    const existingAssignment = store.dispatchAircraftAssignment(dispatchKey);
    const requestedRegistration = cleanKey(req.body?.aircraftRegistration || req.body?.registration || existingAssignment?.registration || '');
    const availableAircraft = await findAvailableAircraftAt(dispatch.dep, dispatchType, requestedRegistration, dispatchKey);
    if (!availableAircraft) {
      res.status(409).json({ error: `出发地 ${cleanKey(dispatch.dep)} 没有可用的 ${dispatchType || '该机型'} 飞机，不能开始该签派。`, dep: cleanKey(dispatch.dep), aircraftType: dispatchType });
      return;
    }
    if (existingAssignment?.registration && requestedRegistration && existingAssignment.registration !== requestedRegistration) {
      res.status(409).json({ error: `该签派领取时已绑定 ${existingAssignment.registration}，不能改用 ${requestedRegistration}。`, assignedAircraftRegistration: existingAssignment.registration });
      return;
    }
    const plannedDepartureMs = Date.parse(dispatch.plannedDepartureAt || dispatch.plannedDeparture || '');
    if (Number.isFinite(plannedDepartureMs)) {
      const delayMinutes = Math.floor((Date.now() - plannedDepartureMs) / 60_000);
      if (delayMinutes > DISPATCH_START_TIMEOUT_MINUTES) {
        const reason = `开始飞行超过计划起飞时间 ${delayMinutes} 分钟，超过 2 小时，本次飞行无效。`;
        await deps.coreDb.markDispatchStartTimeout?.(dispatch.dbId || dispatch.id, session.user.id, reason).catch(() => undefined);
        store.releaseDispatchAircraftAssignment(dispatchKey, { icao: cleanKey(dispatch.dep || DEFAULT_HOME_AIRPORT), status: 'ON_GROUND', label: cleanKey(dispatch.dep || DEFAULT_HOME_AIRPORT), source: 'start-timeout' });
        store.report({ dispatchId: dispatch.dbId || dispatch.id, userId: session.user.id, category: 'START_TIMEOUT', reason, status: 'PENDING' });
        res.status(409).json({ error: reason, startTimeout: true, delayMinutes });
        return;
      }
    }
    const sessionId = `SKY-${cleanKey(dispatch.callsign || dispatch.flightNumber || 'FLT')}-${Date.now()}`;
    await deps.coreDb.markDispatchExecutionStarted?.(dispatch.dbId || dispatch.id, session.user.id, { startedAt: nowIso() }).catch(() => undefined);
    const boundRegistration = existingAssignment?.registration || availableAircraft.registration;
    store.setDispatchAircraftAssignment(dispatchKey, {
      registration: boundRegistration,
      dep: cleanKey(dispatch.dep),
      aircraftType: dispatchType,
      userId: session.user.id,
      source: existingAssignment ? existingAssignment.source || 'schedule-claim' : 'monitoring-start',
      sessionId,
      startedAt: nowIso(),
      uploadCompletedAt: null
    });

    store.abandonActiveSessionsForUser(session.user.id, sessionId);
    const record = store.upsertSession({
      sessionId,
      userId: session.user.id,
      pilot: { id: session.user.id, callsign: session.user.callsign, profile: session.user.profile },
      dispatchId: dispatch.dbId || dispatch.id,
      dispatch,
      aircraftRegistration: boundRegistration,
      aircraftIdentity: req.body?.aircraftIdentity || req.body?.aircraft || {},
      status: 'ACTIVE',
      dep: cleanKey(dispatch.dep),
      arr: cleanKey(dispatch.arr),
      startedAt: nowIso(),
      lastPosition: null
    });
    store.setUserLocation(session.user.id, { icao: null, status: 'IN_FLIGHT', label: '飞行中...', source: 'monitoring-client', sessionId });
    if (record.aircraftRegistration) store.setAircraftLocation(record.aircraftRegistration, { icao: null, status: 'IN_FLIGHT', label: '飞行中...', source: 'monitoring-client', sessionId, assignedDispatchId: dispatchKey, reservedForDispatchId: dispatchKey, dispatchId: dispatchKey, userId: session.user.id });
    io.emit('monitoring:update', { type: 'start', session: record });
    res.status(201).json({ ok: true, sessionId, session: record });
  });

  app.post(['/api/v1/monitoring/client/position', '/api/v1/monitoring/position'], async (req, res) => {
    const session = await deps.getRequiredUser(req, res, true);
    if (!session) return;
    const sessionId = String(req.body?.sessionId || '');
    const record = store.session(sessionId);
    if (!record || record.userId !== session.user.id) { res.status(404).json({ error: '监控会话不存在或不属于当前用户。' }); return; }
    const pos = { ...req.body, receivedAt: nowIso() };
    store.upsertSession({ ...record, lastPosition: pos, status: record.status || 'ACTIVE' });
    io.emit('monitoring:update', { type: 'position', sessionId, position: pos });
    res.json({ ok: true });
  });

  app.post(['/api/v1/monitoring/client/complete', '/api/v1/monitoring/complete'], async (req, res) => {
    const session = await deps.getRequiredUser(req, res, true);
    if (!session) return;
    const sessionId = String(req.body?.sessionId || '');
    const record = store.session(sessionId);
    if (!record || record.userId !== session.user.id) { res.status(404).json({ error: '监控会话不存在或不属于当前用户。' }); return; }
    const uploadCompletedAt = nowIso();
    const evaluation = evaluateFlight({ ...(req.body || {}), startedAt: record.startedAt, endedAt: uploadCompletedAt }, record.dispatch || {});
    const ended = store.upsertSession({ ...record, status: 'ENDED', endedAt: uploadCompletedAt, uploadCompletedAt, uploadState: 'UPLOADED', evaluation, payloadMeta: { samplesCount: evaluation.samplesCount } });
    store.markDispatchUploadCompleted(record.dispatchId, { sessionId, registration: record.aircraftRegistration || null, uploadedAt: uploadCompletedAt, userId: session.user.id });
    const actualArr = evaluation.actualArr || record.dep || DEFAULT_HOME_AIRPORT;
    store.setUserLocation(session.user.id, { icao: actualArr, status: 'ON_GROUND', label: actualArr, source: 'monitoring-client', sessionId });
    if (record.aircraftRegistration) store.safeSetAircraftLocation(record.aircraftRegistration, { icao: actualArr, status: 'ON_GROUND', label: actualArr, source: 'monitoring-client', sessionId }, sessionId);
    const profile = store.profile(session.user.id, session.user);
    if (!evaluation.noCredit && evaluation.status !== 'ACCIDENT' && evaluation.status !== 'FAILED') {
      store.setProfile(session.user.id, { points: Number(profile.points || 0) + Math.max(0, Number(evaluation.score || 0)), totalFlightSeconds: Number(profile.totalFlightSeconds || 0) + Number(evaluation.blockSeconds || 0) });
    }
    if (evaluation.status === 'ACCIDENT' || evaluation.status === 'MANUAL_REVIEW' || evaluation.status === 'FAILED') {
      const reason = evaluation.status === 'ACCIDENT' ? '系统判定本次飞行为事故：签派作废，不计入积分和时长，请管理员复核并通报。' : '系统自动监控发现重着陆、备降或评分异常，请管理员复核。';
      store.report({ sessionId, dispatchId: record.dispatchId, userId: session.user.id, category: 'SYSTEM_MONITORING', reason, status: 'PENDING', evaluation });
    }
    let coreUpdate: any = null;
    let coreSyncError: string | null = null;
    try { coreUpdate = await deps.coreDb.markDispatchMonitoringFinished?.(record.dispatchId, session.user.id, {
      evaluation,
      actualArr,
      actualDep: evaluation.actualDep || record.dep || DEFAULT_HOME_AIRPORT,
      accident: Boolean(evaluation.accident),
      manualReview: evaluation.status === 'MANUAL_REVIEW' || evaluation.status === 'FAILED',
      noCredit: Boolean(evaluation.noCredit)
    }); } catch (error) {
      coreSyncError = error instanceof Error ? error.message : '签派数据库完成状态同步失败';
      store.report({ sessionId, dispatchId: record.dispatchId, userId: session.user.id, category: 'CORE_SYNC_PENDING', reason: coreSyncError, status: 'PENDING' });
    }
    store.releaseDispatchAircraftAssignment(record.dispatchId, { icao: actualArr, status: 'ON_GROUND', label: actualArr, source: 'monitoring-complete', sessionId, uploadCompletedAt }, record.aircraftRegistration || String(req.body?.aircraftRegistration || req.body?.registration || ''));
    io.emit('dispatch:update', coreUpdate || { id: record.dispatchId, status: evaluation.status });
    io.emit('monitoring:update', { type: 'complete', session: ended });
    res.json({ ok: true, session: ended, evaluation, coreSyncPending: Boolean(coreSyncError), coreSyncError });
  });

  app.get('/api/v1/monitoring/me', async (req, res) => {
    const session = await deps.getRequiredUser(req, res, false);
    if (!session) return;
    const profile = store.profile(session.user.id, session.user);
    const sessions = store.sessionsForUser(session.user.id);
    res.json({ ok: true, user: session.user, profile, location: store.userLocation(session.user.id), sessions, reports: Object.values(store.snapshot().reports).filter((r: any) => r.userId === session.user.id), rules: SCORING_RULES, airports: AIRPORTS });
  });

  app.post('/api/v1/monitoring/me/jumpseat', async (req, res) => {
    const session = await deps.getRequiredUser(req, res, true);
    if (!session) return;
    const icao = cleanKey(req.body?.icao || DEFAULT_HOME_AIRPORT);
    if (!validIcao(icao)) { res.status(400).json({ error: '机场 ICAO 格式无效。' }); return; }
    const loc = store.setUserLocation(session.user.id, { icao, status: 'ON_GROUND', label: icao, source: 'player-jumpseat' });
    res.json({ ok: true, location: loc });
  });

  app.get('/api/v1/monitoring/flights/:sessionId', async (req, res) => {
    const session = await deps.getRequiredUser(req, res, false);
    if (!session) return;
    const record = store.session(req.params.sessionId);
    const isOwner = record?.userId === session.user.id;
    const hiddenForUser = Array.isArray(record?.hiddenForUserIds) && record.hiddenForUserIds.map((id: unknown) => String(id)).includes(String(session.user.id));
    if (!record || !isOwner || hiddenForUser) { res.status(404).json({ error: '未找到飞行记录。' }); return; }
    res.json({ ok: true, session: record, reports: store.reportsForSession(req.params.sessionId), rules: SCORING_RULES, airports: AIRPORTS });
  });

  app.delete('/api/v1/monitoring/flights/:sessionId', async (req, res) => {
    const session = await deps.getRequiredUser(req, res, false);
    if (!session) return;
    const hidden = store.hideSessionForUser(req.params.sessionId, session.user.id);
    if (!hidden) { res.status(404).json({ error: '未找到飞行记录。' }); return; }
    io.emit('monitoring:update', { type: 'user-hide-record', sessionId: req.params.sessionId, userId: session.user.id });
    res.json({ ok: true, hidden: true, sessionId: req.params.sessionId });
  });

  app.get('/api/v1/monitoring/admin/flights/:sessionId', async (req, res) => {
    const admin = await deps.getRequiredAdmin(req, res);
    if (!admin) return;
    const record = store.session(req.params.sessionId);
    if (!record) { res.status(404).json({ error: '未找到飞行记录。' }); return; }
    res.json({ ok: true, session: record, reports: store.reportsForSession(req.params.sessionId), rules: SCORING_RULES, airports: AIRPORTS });
  });

  app.delete('/api/v1/monitoring/admin/flights/:sessionId', async (req, res) => {
    const admin = await deps.getRequiredAdmin(req, res);
    if (!admin) return;
    const deleted = store.deleteSessionPermanently(req.params.sessionId);
    if (!deleted) { res.status(404).json({ error: '未找到飞行记录。' }); return; }
    io.emit('monitoring:update', { type: 'admin-delete-record', sessionId: req.params.sessionId, adminUserId: admin.user?.id || admin.id });
    res.json({ ok: true, deleted: true, sessionId: req.params.sessionId });
  });


  app.post('/api/v1/monitoring/admin/flights/:sessionId/review', async (req, res) => {
    const admin = await deps.getRequiredAdmin(req, res);
    if (!admin) return;
    const reviewed = store.applyAdminReview(req.params.sessionId, req.body || {}, admin.user || admin);
    if (!reviewed) { res.status(404).json({ error: '未找到飞行记录。' }); return; }
    io.emit('monitoring:update', { type: 'admin-review', session: reviewed });
    res.json({ ok: true, session: reviewed, reports: store.reportsForSession(req.params.sessionId), profile: reviewed.userId ? store.profile(reviewed.userId) : null });
  });

  app.post('/api/v1/monitoring/flights/:sessionId/reports', async (req, res) => {
    const session = await deps.getRequiredUser(req, res, true);
    if (!session) return;
    const record = store.session(req.params.sessionId);
    if (!record || record.userId !== session.user.id) { res.status(404).json({ error: '未找到飞行记录。' }); return; }
    const category = cleanKey(req.body?.category || 'OTHER');
    const reason = String(req.body?.reason || '').trim();
    if (!reason) { res.status(400).json({ error: '异常报告必须填写说明。' }); return; }
    const report = store.report({ sessionId: req.params.sessionId, dispatchId: record.dispatchId, userId: session.user.id, category, reason, status: 'PENDING' });
    io.emit('monitoring:update', { type: 'report', report });
    res.status(201).json({ ok: true, report });
  });

  app.get('/api/v1/monitoring/admin/overview', async (req, res) => {
    const admin = await deps.getRequiredAdmin(req, res);
    if (!admin) return;
    let users: any[] = [];
    let fleet: any[] = [];
    try { users = await deps.coreDb.listUsers(); } catch { users = []; }
    try { fleet = await deps.coreDb.listFleetAircraft(); } catch { fleet = []; }
    const snapshot = store.snapshot();
    res.json({ ok: true, users, fleet, profiles: snapshot.userProfiles, userLocations: snapshot.userLocations, aircraftLocations: snapshot.aircraftLocations, sessions: store.allSessions(), reports: Object.values(snapshot.reports), rules: SCORING_RULES, airports: AIRPORTS });
  });

  app.put('/api/v1/monitoring/admin/users/:userId', async (req, res) => {
    const admin = await deps.getRequiredAdmin(req, res);
    if (!admin) return;
    const profile = store.setProfile(req.params.userId, {
      rankCode: cleanKey(req.body?.rankCode || 'CADET'),
      rankName: String(req.body?.rankName || '学员'),
      points: Number(req.body?.points || 0),
      qualifications: Array.isArray(req.body?.qualifications) ? req.body.qualifications.map(commonAircraftCode).filter(Boolean) : String(req.body?.qualifications || '').split(/[,，\s]+/).map(commonAircraftCode).filter(Boolean)
    });
    res.json({ ok: true, profile });
  });

  app.post('/api/v1/monitoring/admin/aircraft/:registration/jumpseat', async (req, res) => {
    const admin = await deps.getRequiredAdmin(req, res);
    if (!admin) return;
    const icao = cleanKey(req.body?.icao || DEFAULT_HOME_AIRPORT);
    if (!validIcao(icao)) { res.status(400).json({ error: '机场 ICAO 格式无效。' }); return; }
    const loc = store.setAircraftLocation(req.params.registration, { icao, status: 'ON_GROUND', label: icao, source: 'admin-jumpseat' });
    res.json({ ok: true, location: loc });
  });
}
