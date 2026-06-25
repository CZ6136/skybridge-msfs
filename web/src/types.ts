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

export interface TrailPoint {
  lat: number;
  lon: number;
  altitudeFt: number;
  groundSpeedKt: number;
  headingDeg: number;
  at: string;
}

export interface ActiveFlight {
  id: string;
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
  firstSeenAt: string;
  updatedAt: string;
  aircraftRegistration?: string | null;
  registration?: string | null;
  assignedRegistration?: string | null;
  assignedAircraftRegistration?: string | null;
  monitorLaunchInfo?: {
    kind?: string;
    version?: number;
    serverUrl?: string;
    token?: string;
    dispatchId?: string;
    registration?: string;
    aircraftRegistration?: string;
    assignedRegistration?: string;
    assignedAircraftRegistration?: string;
    callsign?: string;
    flightNumber?: string;
    dep?: string;
    arr?: string;
    aircraftType?: string;
  } | null;
  monitorLaunchError?: string | null;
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
  allowedAircraftTypes?: string[];
  route: string;
  altitude: string;
  remarks: string;
  releaseNumber?: string | null;
  source?: string | null;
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
  briefing?: DispatchBriefing | null;
  status?: string;
  userId?: string | null;
  user?: CoreUser | null;
  aircraftModel?: AircraftModelRecord | null;
  assignedAircraftRegistration?: string | null;
  aircraftRegistration?: string | null;
  monitoringAssignment?: { registration?: string | null; dep?: string | null; aircraftType?: string | null } | null;
  schedule?: FlightScheduleRecord | null;
  createdAt: string;
  updatedAt: string;
  releasedAt?: string | null;
}

export interface DispatchBriefing {
  releaseNumber: string;
  flightNumber: string;
  dep: string;
  arr: string;
  aircraftType: string;
  planningMode?: 'simbrief-authoritative' | 'local-estimator' | 'simbrief-required';
  generation?: { mode: 'auto-local' | 'simbrief-imported' | 'simbrief-required'; generatedAt: string; variabilityNote: string };
  aircraftProfile?: {
    source: string;
    code: string;
    seats?: number;
    oewKg?: number;
    maxFuelKg?: number;
    note: string;
  };
  cruiseAltitude: string;
  routeText: string;
  route: {
    tokens: string[];
    fixes: Array<{ ident: string; airway?: string; type?: string; lat?: number; lon?: number }>;
    distanceNm: number;
    estimatedEnrouteMinutes: number;
    source: string;
  };
  payload: {
    passengerCount: number;
    cargoKg: number;
    payloadKg: number;
    estimatedZfwKg: number;
    averagePassengerKg: number;
    loadFactorPct?: number;
    oewKg?: number;
    towKg?: number;
    landingWeightKg?: number;
  };
  fuel: {
    blockFuelKg: number;
    tripFuelKg: number;
    reserveFuelKg: number;
    alternateFuelKg: number;
    taxiFuelKg: number;
    contingencyFuelKg: number;
    contingencyPercent?: number;
    takeoffFuelKg?: number;
    landingFuelKg?: number;
    enduranceMinutes: number;
    source: string;
  };
  weather: {
    generatedAt: string;
    provider: string;
    departure?: WeatherBrief;
    arrival?: WeatherBrief;
    alternates: WeatherBrief[];
    enroute: WeatherBrief[];
    enrouteWinds?: EnrouteWindBrief[];
    maps?: WeatherMapBrief[];
    notes?: string[];
  };
  ofp: { text: string; source: string; generatedAt: string; limitations: string[]; htmlAvailable?: boolean; pdfUrl?: string; imageLinks?: string[] };
}

export interface WeatherBrief {
  icao: string;
  metar?: string | null;
  taf?: string | null;
  observationTime?: string | null;
  forecastTime?: string | null;
  source: string;
  error?: string;
}

export interface WeatherMapBrief {
  title: string;
  source: string;
  url: string;
  kind: string;
  note?: string;
}

export interface EnrouteWindBrief {
  ident: string;
  airway?: string;
  flightLevel?: string;
  lat?: number | string;
  lon?: number | string;
  windDirDeg?: number;
  windSpeedKt?: number;
  oatC?: number;
  gsKt?: number;
  moraFt?: number;
}

export interface FlightScheduleRecord {
  id: string;
  baseScheduleId?: string;
  scheduleType?: 'ONE_TIME' | 'WEEKLY_OCCURRENCE' | 'WEEKLY_TEMPLATE';
  occurrenceKey?: string;
  isWeekly?: boolean;
  flightNumber: string;
  callsign?: string | null;
  dep: string;
  arr: string;
  plannedDepartureAt?: string | null;
  plannedArrivalAt?: string | null;
  cancelAfterMinutes: number;
  minRankCode?: string | null;
  allowMultiCrew: boolean;
  remarks?: string | null;
  status: string;
  route?: RouteRecord;
  aircraftModel?: AircraftModelRecord | null;
  allowedAircraftTypes?: string[];
  allowedAircraftModels?: Array<{ aircraftModel: AircraftModelRecord }>;
  dispatches?: DispatchRecord[];
  assignedUserId?: string | null;
  assignedUser?: CoreUser | null;
  daysOfWeek?: number[];
  departureTime?: string;
  arrivalTime?: string;
}



export interface CoreCounts {
  users: number;
  aircraftModels: number;
  fleetAircraft: number;
  liveries: number;
  routes: number;
  flightSchedules: number;
  dispatches: number;
  acarsSessions: number;
  telemetryPoints: number;
  scoreRules: number;
  adminAuditLogs: number;
  invitationCodes?: number;
  membershipApplications?: number;
  userSessions?: number;
}

export interface CoreDatabaseStatus {
  enabled: boolean;
  connected: boolean;
  provider: string;
  databaseUrl: string;
  error?: string;
}

export interface CoreSummary {
  status: CoreDatabaseStatus;
  counts: CoreCounts;
  models: Array<{ table: string; purpose: string }>;
}

export interface HealthPayload {
  ok: boolean;
  service: string;
  version: string;
  activeFlights: number;
  dispatches: number;
  storage: string;
  database?: CoreDatabaseStatus;
  coreCounts?: CoreCounts;
  time: string;
}

export interface SimbriefSummary {
  flightNumber: string;
  callsign: string;
  origin: string;
  destination: string;
  aircraftType: string;
  allowedAircraftTypes?: string[];
  route: string;
  cruiseAltitude: string;
  distance: string;
  ete: string;
  scheduledDepartureAt?: string;
  scheduledArrivalAt?: string;
  fuelPlan?: {
    blockFuel?: number;
    tripFuel?: number;
    reserveFuel?: number;
    alternateFuel?: number;
    taxiFuel?: number;
    contingencyFuel?: number;
    takeoffFuel?: number;
    landingFuel?: number;
    unit?: string;
  };
  weights?: {
    passengerCount?: number;
    cargoKg?: number;
    payloadKg?: number;
    zfwKg?: number;
    oewKg?: number;
    towKg?: number;
    landingWeightKg?: number;
    unit?: string;
  };
  ofp?: { text?: string; html?: string; pdfUrl?: string; imageLinks?: string[]; format?: string };
  navlog?: EnrouteWindBrief[];
}

export interface UserProfile {
  displayName: string;
  avatarUrl?: string | null;
  qqNumber?: string | null;
  department?: string | null;
  bio?: string | null;
}

export interface CoreUser {
  id: string;
  callsign?: string | null;
  email?: string | null;
  studentId?: string | null;
  status: string;
  createdAt: string;
  updatedAt?: string;
  profile?: UserProfile | null;
  ranks?: Array<{ code: string; name: string; grantedAt?: string }>;
  typeRatings?: Array<{ aircraftModel?: AircraftModelRecord; status: string }>;
  stats?: {
    totalFlightSeconds: number;
    validFlightSeconds: number;
    score: number;
    flightCount: number;
    passCount: number;
    failCount: number;
  } | null;
  adminRoles?: Array<{ code: string; name: string; description?: string | null }>;
  isAdmin?: boolean;
  membershipApplications?: MembershipApplication[];
}

export interface AuthSession {
  id: string;
  scope: 'USER' | 'ADMIN';
  expiresAt: string;
  user: CoreUser;
}

export interface AuthConfig {
  qqConfigured: boolean;
  devQqLoginEnabled: boolean;
  redirectUri: string;
}

export interface MembershipApplication {
  id: string;
  userId: string;
  invitationCodeId?: string | null;
  inviteCodeSnapshot?: string | null;
  status: string;
  requestedCallsign?: string | null;
  displayName?: string | null;
  qqNumber?: string | null;
  department?: string | null;
  applicantNote?: string | null;
  reviewerNote?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  user?: CoreUser;
  invitationCode?: InvitationCode | null;
}

export interface InvitationCode {
  id: string;
  code: string;
  description?: string | null;
  maxUses?: number | null;
  usedCount: number;
  disabled: boolean;
  expiresAt?: string | null;
  createdAt: string;
  updatedAt: string;
  _count?: { applications?: number };
}

export interface AircraftModelRecord {
  id: string;
  code: string;
  manufacturer?: string | null;
  name: string;
  category: string;
  icaoType?: string | null;
  engineCount?: number | null;
  allowed: boolean;
  msfsAtcType?: string | null;
  msfsAtcModel?: string | null;
  msfsAliases?: string[] | null;
  msfsTitlePatterns?: string[] | null;
  _count?: { fleetAircraft?: number; typeRatings?: number };
}

export interface RouteRecord {
  id: string;
  code: string;
  dep: string;
  arr: string;
  name?: string | null;
  distanceNm?: number | null;
  defaultAltitude?: string | null;
  routeText: string;
  status: string;
  _count?: { schedules?: number; dispatches?: number };
}

export interface FleetAircraftRecord {
  id: string;
  registration: string;
  tailNumber?: string | null;
  status: string;
  totalHours?: number;
  totalCycles?: number;
  remarks?: string | null;
  aircraftModel?: AircraftModelRecord;
  aircraftModelCode?: string | null;
  livery?: { code: string; name: string } | null;
  locationIcao?: string | null;
  locationLabel?: string | null;
  monitoringLocation?: { icao?: string | null; status?: string | null; label?: string | null; source?: string | null; assignment?: unknown } | null;
  boundDispatchId?: string | null;
  assignedDispatchId?: string | null;
  isDispatchBound?: boolean;
}
