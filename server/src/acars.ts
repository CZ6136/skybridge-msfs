import type { AcarsPhase, AcarsTelemetryInput, ActiveFlight, TelemetryPoint, TrailPoint } from './types.js';

function toNumber(value: unknown, fallback: number | null = null): number | null {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toBoolean(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    return ['1', 'true', 'yes', 'y', 'on'].includes(normalized);
  }
  return false;
}

function normalizedHeading(value: unknown): number {
  const parsed = toNumber(value, 0) ?? 0;
  return ((parsed % 360) + 360) % 360;
}

function optionalNumber(value: unknown): number | undefined {
  const parsed = toNumber(value, null);
  return parsed === null ? undefined : parsed;
}

function upper(value: unknown, fallback = ''): string {
  return String(value ?? fallback).trim().toUpperCase();
}

export function inferPhase(input: {
  altitudeFt: number;
  groundSpeedKt: number;
  verticalSpeedFpm: number;
  onGround: boolean;
}): AcarsPhase {
  const { altitudeFt, groundSpeedKt, verticalSpeedFpm, onGround } = input;

  if (onGround && groundSpeedKt < 3) return 'PARKED';
  if (onGround && groundSpeedKt < 40) return 'TAXI';
  if (onGround) return 'TAKEOFF';
  if (!onGround && altitudeFt < 800 && verticalSpeedFpm < -250) return 'LANDING';
  if (!onGround && altitudeFt < 1500 && verticalSpeedFpm > 250) return 'TAKEOFF';
  if (!onGround && verticalSpeedFpm > 700) return 'CLIMB';
  if (!onGround && verticalSpeedFpm < -700) return 'DESCENT';
  if (!onGround && altitudeFt < 3000 && groundSpeedKt < 210) return 'APPROACH';
  if (!onGround) return 'CRUISE';
  return 'UNKNOWN';
}

export function normalizeTelemetry(body: AcarsTelemetryInput): TelemetryPoint {
  const callsign = upper(body.callsign || body.flightNumber);
  if (!callsign) throw new Error('callsign is required');

  const lat = toNumber(body.lat ?? body.latitude, null);
  const lon = toNumber(body.lon ?? body.longitude, null);
  if (lat === null || lon === null) throw new Error('lat/lon are required');
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    throw new Error('lat/lon out of range');
  }

  const altitudeFt = Math.max(0, toNumber(body.altitudeFt ?? body.altitude, 0) ?? 0);
  const groundSpeedKt = Math.max(0, toNumber(body.groundSpeedKt ?? body.groundspeed ?? body.groundSpeed, 0) ?? 0);
  const verticalSpeedFpm = toNumber(body.verticalSpeedFpm ?? body.verticalSpeed ?? body.vs, 0) ?? 0;
  const headingDeg = normalizedHeading(body.headingDeg ?? body.heading);
  const onGround = toBoolean(body.onGround);

  const inferred = inferPhase({ altitudeFt, groundSpeedKt, verticalSpeedFpm, onGround });
  const phase = body.phase || inferred;
  const receivedAt = new Date().toISOString();

  return {
    sessionId: String(body.sessionId || callsign),
    callsign,
    pilotId: String(body.pilotId || body.userId || 'local-pilot'),
    aircraftType: upper(body.aircraftType || body.type, 'UNK'),
    flightNumber: upper(body.flightNumber || callsign),
    dep: upper(body.dep || body.origin),
    arr: upper(body.arr || body.destination),
    route: String(body.route || ''),
    lat,
    lon,
    altitudeFt,
    groundSpeedKt,
    verticalSpeedFpm,
    headingDeg,
    onGround,
    phase,
    source: String(body.source || 'acars'),
    simTime: body.simTime || null,
    receivedAt,
    network: body.network ? String(body.network) : undefined,
    transponder: body.transponder ? String(body.transponder) : undefined,
    fuelKg: optionalNumber(body.fuelKg),
    zfwKg: optionalNumber(body.zfwKg)
  };
}

export function mergeActiveFlight(previous: ActiveFlight | undefined, point: TelemetryPoint): ActiveFlight {
  const trail: TrailPoint[] = previous?.trail ? [...previous.trail] : [];
  trail.push({
    lat: point.lat,
    lon: point.lon,
    altitudeFt: point.altitudeFt,
    groundSpeedKt: point.groundSpeedKt,
    headingDeg: point.headingDeg,
    at: point.receivedAt
  });

  return {
    ...point,
    id: point.sessionId || point.callsign,
    firstSeenAt: previous?.firstSeenAt || point.receivedAt,
    updatedAt: point.receivedAt,
    trail: trail.slice(-240)
  };
}

export function publicFlight(flight: ActiveFlight): ActiveFlight {
  return {
    ...flight,
    trail: flight.trail.slice(-120)
  };
}
