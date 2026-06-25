export type AcarsPhase =
  | 'PARKED'
  | 'PUSHBACK'
  | 'TAXI'
  | 'TAKEOFF'
  | 'CLIMB'
  | 'CRUISE'
  | 'DESCENT'
  | 'APPROACH'
  | 'LANDING'
  | 'ARRIVED'
  | 'UNKNOWN';

export interface AcarsTelemetryInput {
  sessionId?: string;
  callsign?: string;
  pilotId?: string;
  userId?: string;
  aircraftType?: string;
  type?: string;
  flightNumber?: string;
  dep?: string;
  origin?: string;
  arr?: string;
  destination?: string;
  route?: string;
  lat?: number | string;
  latitude?: number | string;
  lon?: number | string;
  longitude?: number | string;
  altitudeFt?: number | string;
  altitude?: number | string;
  groundSpeedKt?: number | string;
  groundspeed?: number | string;
  groundSpeed?: number | string;
  verticalSpeedFpm?: number | string;
  verticalSpeed?: number | string;
  vs?: number | string;
  headingDeg?: number | string;
  heading?: number | string;
  onGround?: boolean | number | string;
  phase?: AcarsPhase;
  source?: string;
  simTime?: string | null;
  network?: string;
  transponder?: string;
  fuelKg?: number | string;
  zfwKg?: number | string;
}

export interface TelemetryPoint {
  sessionId: string;
  callsign: string;
  pilotId: string;
  aircraftType: string;
  flightNumber: string;
  dep: string;
  arr: string;
  route: string;
  lat: number;
  lon: number;
  altitudeFt: number;
  groundSpeedKt: number;
  verticalSpeedFpm: number;
  headingDeg: number;
  onGround: boolean;
  phase: AcarsPhase;
  source: string;
  simTime: string | null;
  receivedAt: string;
  network?: string;
  transponder?: string;
  fuelKg?: number;
  zfwKg?: number;
}

export interface TrailPoint {
  lat: number;
  lon: number;
  altitudeFt: number;
  groundSpeedKt: number;
  headingDeg: number;
  at: string;
}

export interface ActiveFlight extends TelemetryPoint {
  id: string;
  firstSeenAt: string;
  updatedAt: string;
  trail: TrailPoint[];
}

export interface DispatchRecord {
  id: string;
  dbId?: string;
  callsign: string;
  flightNumber?: string;
  scheduleId?: string | null;
  dep: string;
  arr: string;
  aircraftType: string;
  route: string;
  altitude: string;
  remarks: string;
  status?: string;
  userId?: string | null;
  releaseNumber?: string;
  source?: string;
  plannedDepartureAt?: string | null;
  plannedArrivalAt?: string | null;
  expiresAt?: string | null;
  bookedAt?: string | null;
  passengerCount?: number | null;
  cargoKg?: number | null;
  payloadKg?: number | null;
  zfwKg?: number | null;
  blockFuelKg?: number | null;
  tripFuelKg?: number | null;
  reserveFuelKg?: number | null;
  alternateFuelKg?: number | null;
  briefing?: unknown;
  createdAt: string;
  updatedAt: string;
}

export interface LocalDatabase {
  meta: {
    schemaVersion: 1;
    updatedAt: string;
  };
  dispatches: DispatchRecord[];
  activeFlightSnapshots: ActiveFlight[];
  telemetry: TelemetryPoint[];
}

export interface SimbriefSummary {
  flightNumber: string;
  callsign: string;
  origin: string;
  destination: string;
  aircraftType: string;
  route: string;
  cruiseAltitude: string;
  distance: string;
  ete: string;
  scheduledDepartureAt?: string;
  scheduledArrivalAt?: string;
  fuelPlan: {
    blockFuel?: number;
    tripFuel?: number;
    reserveFuel?: number;
    alternateFuel?: number;
    taxiFuel?: number;
    contingencyFuel?: number;
    takeoffFuel?: number;
    landingFuel?: number;
    unit?: 'kg' | 'lb' | 'unknown';
  };
  weights: {
    passengerCount?: number;
    cargoKg?: number;
    payloadKg?: number;
    zfwKg?: number;
    oewKg?: number;
    towKg?: number;
    landingWeightKg?: number;
    unit?: 'kg' | 'lb' | 'unknown';
  };
  ofp: {
    text?: string;
    html?: string;
    pdfUrl?: string;
    imageLinks?: string[];
    format?: string;
  };
  navlog: Array<{
    ident?: string;
    name?: string;
    type?: string;
    lat?: string;
    lon?: string;
    airway?: string;
    flightLevel?: string;
    windDirDeg?: number;
    windSpeedKt?: number;
    oatC?: number;
    gsKt?: number;
    moraFt?: number;
  }>;
}
