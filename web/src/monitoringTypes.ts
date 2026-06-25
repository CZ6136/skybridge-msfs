export interface MonitoringProfile {
  userId: string;
  rankCode: string;
  rankName: string;
  points: number;
  totalFlightSeconds: number;
  qualifications: string[];
}

export interface MonitoringLocation {
  userId?: string;
  registration?: string;
  icao?: string | null;
  status: string;
  label?: string;
  source?: string;
  updatedAt: string;
}

export interface MonitoringScoreItem {
  code: string;
  label: string;
  points: number;
  [key: string]: unknown;
}

export interface MonitoringEvaluation {
  status: string;
  score: number;
  scoreItems: MonitoringScoreItem[];
  blockSeconds: number;
  airborneSeconds: number;
  touchdown?: any;
  touchdowns?: any[];
  touchdownCount?: number;
  touchAndGo?: boolean;
  touchdownAverages?: any;
  takeoff?: any;
  actualArr?: string;
  actualDep?: string;

  // Added for the monitoring detail page.
  // The backend may include these after parsing uploaded local monitoring records.
  aircraft?: any;
  samplesCount?: number;
  telemetrySeries?: Array<{ timestamp?: string | null; elapsedSec: number; altitudeFt: number; groundSpeedKt: number; verticalSpeedFpm?: number; onGround?: boolean; phase?: string }>;
  accident?: boolean;
  accidentReasons?: any[];
  noCredit?: boolean;
  adminReview?: any;
}

export interface MonitoringSession {
  sessionId: string;
  userId: string;
  dispatchId?: string;
  status: string;
  dep?: string;
  arr?: string;
  actualArr?: string;
  actualDep?: string;
  startedAt?: string;
  endedAt?: string;
  dispatch?: any;
  aircraftRegistration?: string;
  aircraftIdentity?: any;
  evaluation?: MonitoringEvaluation;
  adminReview?: any;
  reviewStatus?: string;
  reviewedAt?: string;
}

export interface MonitoringMePayload {
  ok: boolean;
  user: any;
  profile: MonitoringProfile;
  location: MonitoringLocation;
  sessions: MonitoringSession[];
  reports: any[];
  rules: any;
  airports: any[];
}

export interface MonitoringAdminPayload {
  ok: boolean;
  users: any[];
  fleet: any[];
  profiles: Record<string, MonitoringProfile>;
  userLocations: Record<string, MonitoringLocation>;
  aircraftLocations: Record<string, MonitoringLocation>;
  sessions: MonitoringSession[];
  reports: any[];
  rules: any;
  airports: any[];
}
