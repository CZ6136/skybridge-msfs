export interface MonitoringStartRequest {
  dispatchId: string;
  selectedAircraftType?: string;
  msfsAircraft: {
    title?: string | null;
    atcType?: string | null;
    atcModel?: string | null;
    typeDesignator?: string | null;
  };
}

export type MonitoringFlightPhase =
  | 'PARKED' | 'PUSHBACK' | 'TAXI' | 'TAKEOFF' | 'CLIMB' | 'CRUISE'
  | 'DESCENT' | 'APPROACH' | 'LANDING' | 'ARRIVED' | 'UNKNOWN';

export interface MonitoringSample {
  at: string;
  phase: MonitoringFlightPhase;
  lat?: number;
  lon?: number;
  altitudeFt?: number;
  groundSpeedKt?: number;
  verticalSpeedFpm?: number;
  headingDeg?: number;
  onGround?: boolean;
  gearHandlePosition?: number;
  gearTotalPctExtended?: number;
  flapsHandleIndex?: number;
  flapsLeftPercent?: number;
  flapsRightPercent?: number;
  enginesRunning?: boolean;
}

export interface MonitoringEvent {
  at: string;
  type: string;
  severity?: 'INFO' | 'WARN' | 'ERROR';
  message: string;
  data?: unknown;
}

export interface MonitoringCompleteRequest {
  dispatchId: string;
  sessionId: string;
  startedAt: string;
  endedAt: string;
  msfsAircraft: MonitoringStartRequest['msfsAircraft'];
  summary: {
    flightNumber?: string;
    dep?: string;
    arr?: string;
    selectedAircraftType?: string;
    blockTimeSeconds?: number;
    airborneTimeSeconds?: number;
    engineShutdownConfirmed?: boolean;
  };
  samples: MonitoringSample[];
  events: MonitoringEvent[];
}
