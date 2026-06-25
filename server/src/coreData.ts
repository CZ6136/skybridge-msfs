import crypto from 'node:crypto';
import type { AppConfig } from './config.js';
import { redactDatabaseUrl } from './config.js';
import { addMinutes, briefingFromSimbrief, buildDispatchBriefing, estimateScheduleArrival, isDispatchExpired, normalizeIcao, parseNumber } from './dispatchPlanning.js';
import { fetchLatestSimbrief } from './simbrief.js';
import type { ActiveFlight, DispatchRecord, TelemetryPoint } from './types.js';
import { aircraftModelMatchesMsfs, buildAircraftMismatchMessage, validateAircraftCode } from './aircraftIdentity.js';
import { evaluateMonitoringUpload, eventsFromEvaluation } from './monitoringRules.js';
import type { MonitoringStartRequest, MonitoringCompleteRequest } from './monitoringApiTypes.js';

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
  invitationCodes: number;
  membershipApplications: number;
  userSessions: number;
}

export interface CoreDatabaseStatus {
  enabled: boolean;
  connected: boolean;
  provider: 'postgresql/prisma' | 'disabled';
  databaseUrl: string;
  error?: string;
}

export interface CoreSummary {
  status: CoreDatabaseStatus;
  counts: CoreCounts;
  models: Array<{ table: string; purpose: string }>;
}

export interface CreateUserInput {
  callsign?: string;
  email?: string;
  studentId?: string;
  displayName: string;
  qqNumber?: string;
  department?: string;
}

export interface CreateAircraftModelInput {
  code: string;
  manufacturer?: string;
  name: string;
  category?: string;
  icaoType?: string;
  engineCount?: number;
  allowed?: boolean;
  msfsAtcType?: string;
  msfsAtcModel?: string;
  msfsAliases?: unknown;
  msfsTitlePatterns?: unknown;
}

export interface UpdateAircraftModelInput {
  code?: string;
  manufacturer?: string | null;
  name?: string;
  category?: string;
  icaoType?: string | null;
  engineCount?: number | null;
  allowed?: boolean;
  msfsAtcType?: string | null;
  msfsAtcModel?: string | null;
  msfsAliases?: unknown;
  msfsTitlePatterns?: unknown;
}

export interface CreateRouteInput {
  code?: string;
  dep: string;
  arr: string;
  name?: string;
  distanceNm?: number;
  defaultAltitude?: string;
  routeText: string;
}

export interface CreateFleetAircraftInput {
  registration: string;
  tailNumber?: string;
  aircraftModelCode: string;
  remarks?: string;
}

export interface UpdateFleetAircraftInput {
  registration?: string;
  tailNumber?: string | null;
  aircraftModelCode?: string;
  status?: string;
  remarks?: string | null;
}

export interface QqProfileInput {
  openId: string;
  nickname?: string;
  avatarUrl?: string;
  qqNumber?: string;
  raw?: unknown;
}

export interface DevQqRegisterInput extends QqProfileInput {
  invitationCode: string;
  displayName?: string;
  callsign?: string;
  email?: string;
  department?: string;
}

export interface SessionMetaInput {
  userAgent?: string;
  ip?: string;
}

export interface SubmitApplicationInput {
  invitationCode: string;
  displayName?: string;
  callsign?: string;
  qqNumber?: string;
  department?: string;
  applicantNote?: string;
}

export interface AdminLoginInput {
  username: string;
  password: string;
}

export interface CreateInvitationInput {
  code: string;
  description?: string;
  maxUses?: number | null;
  expiresAt?: string | null;
}

export interface UpdateProfileInput {
  displayName?: string;
  avatarUrl?: string;
  qqNumber?: string;
  department?: string;
  bio?: string;
  email?: string;
}

export interface AdminUpdateUserInput extends UpdateProfileInput {
  callsign?: string;
  status?: 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  rankCode?: string;
  rankName?: string;
}

export interface CreateFlightScheduleInput {
  scheduleType?: 'ONE_TIME' | 'WEEKLY';
  flightNumber?: string;
  callsign?: string;
  dep: string;
  arr: string;
  aircraftType?: string;
  aircraftTypes?: string[];
  allowedAircraftTypes?: string[];
  aircraftModelCodes?: string[];
  routeText?: string;
  cruiseAltitude?: string;
  plannedDepartureAt?: string;
  plannedArrivalAt?: string;
  weekStartDate?: string;
  departureTime?: string;
  arrivalTime?: string;
  daysOfWeek?: number[];
  returnEnabled?: boolean;
  returnFlightNumber?: string;
  returnDaysOfWeek?: number[];
  returnDepartureTime?: string;
  returnArrivalTime?: string;
  returnPlannedDepartureAt?: string;
  returnPlannedArrivalAt?: string;
  returnRouteText?: string;
  cancelAfterMinutes?: number;
  minRankCode?: string;
  allowMultiCrew?: boolean;
  passengerCount?: number;
  cargoKg?: number;
  costIndex?: number;
  remarks?: string;
}

export interface SimbriefImportInput {
  username?: string;
  userid?: string;
}

export interface MonitoringDispatchFinishInput {
  evaluation?: any;
  actualArr?: string | null;
  actualDep?: string | null;
  accident?: boolean;
  manualReview?: boolean;
  noCredit?: boolean;
}

export interface CoreDataService {
  status(): Promise<CoreDatabaseStatus>;
  summary(): Promise<CoreSummary>;
  listUsers(): Promise<unknown[]>;
  createUser(input: CreateUserInput): Promise<unknown>;
  listAircraftModels(): Promise<unknown[]>;
  createAircraftModel(input: CreateAircraftModelInput): Promise<unknown>;
  updateAircraftModel(aircraftModelId: string, input: UpdateAircraftModelInput, adminUserId: string): Promise<unknown>;
  listRoutes(): Promise<unknown[]>;
  createRoute(input: CreateRouteInput): Promise<unknown>;
  listFleetAircraft(): Promise<unknown[]>;
  createFleetAircraft(input: CreateFleetAircraftInput): Promise<unknown>;
  updateFleetAircraft(fleetAircraftId: string, input: UpdateFleetAircraftInput, adminUserId?: string): Promise<unknown>;
  listFlightSchedules(options?: { view?: string; date?: string }): Promise<unknown[]>;
  createFlightSchedule(input: CreateFlightScheduleInput, adminUserId?: string): Promise<unknown>;
  cancelFlightSchedule(scheduleId: string, adminUserId: string, reason?: string): Promise<unknown>;
  deleteFlightSchedule(scheduleId: string, adminUserId: string): Promise<unknown>;
  updateFlightScheduleRoute(scheduleId: string, input: { routeText?: string }, adminUserId: string): Promise<unknown>;
  updateFlightScheduleAircraft(scheduleId: string, input: { aircraftTypes?: string[] }, adminUserId: string): Promise<unknown>;
  selectFlightSchedule(scheduleId: string, userId: string, occurrence?: { occurrenceKey?: string; plannedDepartureAt?: string; plannedArrivalAt?: string; aircraftType?: string }): Promise<unknown>;
  startMonitoringFlight(userId: string, input: MonitoringStartRequest): Promise<unknown>;
  completeMonitoringFlight(userId: string, input: MonitoringCompleteRequest): Promise<unknown>;
  markDispatchExecutionStarted(dispatchId: string, userId: string, meta?: { startedAt?: string }): Promise<unknown>;
  markDispatchStartTimeout(dispatchId: string, userId: string, reason?: string): Promise<unknown>;
  markDispatchMonitoringFinished(dispatchId: string, userId: string, input: MonitoringDispatchFinishInput): Promise<unknown>;
  listDispatches(): Promise<unknown[]>;
  createDispatch(input: Partial<DispatchRecord>, adminUserId?: string): Promise<unknown>;
  selectDispatch(dispatchId: string, userId: string): Promise<unknown>;
  getDispatchPackage(dispatchId: string, userId?: string, isAdmin?: boolean): Promise<unknown>;
  refreshDispatchBriefing(dispatchId: string, userId?: string, isAdmin?: boolean): Promise<unknown>;
  importSimbriefToDispatch(dispatchId: string, input: SimbriefImportInput, userId?: string, isAdmin?: boolean): Promise<unknown>;
  updateDispatchRoute(dispatchId: string, input: { routeText?: string }, userId?: string, isAdmin?: boolean): Promise<unknown>;
  cancelDispatchSelection(dispatchId: string, userId?: string, isAdmin?: boolean): Promise<unknown>;
  recordManualDispatch(dispatch: DispatchRecord): Promise<void>;
  recordTelemetry(point: TelemetryPoint, activeFlight?: ActiveFlight): Promise<void>;
  markAcarsSessionEnded(sessionId: string, status: 'ENDED' | 'CANCELLED'): Promise<void>;
  qqLogin(profile: QqProfileInput, meta?: SessionMetaInput): Promise<unknown>;
  devQqLogin(profile: QqProfileInput, meta?: SessionMetaInput): Promise<unknown>;
  devQqRegister(input: DevQqRegisterInput, meta?: SessionMetaInput): Promise<unknown>;
  adminLogin(input: AdminLoginInput, meta?: SessionMetaInput, userId?: string): Promise<unknown>;
  getSession(token: string, scope?: 'USER' | 'ADMIN'): Promise<unknown | null>;
  revokeSession(token: string): Promise<void>;
  submitMembershipApplication(userId: string, input: SubmitApplicationInput): Promise<unknown>;
  listMembershipApplications(status?: string): Promise<unknown[]>;
  approveMembershipApplication(applicationId: string, adminUserId: string, reviewerNote?: string): Promise<unknown>;
  rejectMembershipApplication(applicationId: string, adminUserId: string, reviewerNote?: string): Promise<unknown>;
  listInvitationCodes(): Promise<unknown[]>;
  createInvitationCode(input: CreateInvitationInput, adminUserId?: string): Promise<unknown>;
  updateMyProfile(userId: string, input: UpdateProfileInput): Promise<unknown>;
  adminUpdateUser(userId: string, input: AdminUpdateUserInput, adminUserId: string): Promise<unknown>;
  adminDeleteUser(userId: string, adminUserId: string): Promise<unknown>;
  adminDeleteDispatch(dispatchId: string, adminUserId: string): Promise<unknown>;
  adminDeleteFleetAircraft(fleetAircraftId: string, adminUserId: string): Promise<unknown>;
  adminDeleteAircraftModel(aircraftModelId: string, adminUserId: string): Promise<unknown>;
  disconnect(): Promise<void>;
}

const MODEL_CATALOG = [
  { table: 'users', purpose: '用户基础信息与账号主表' },
  { table: 'user_auth_accounts', purpose: 'QQ、管理员账号、未来其他登录方式' },
  { table: 'user_profiles', purpose: '昵称、头像、社区资料、个人简介' },
  { table: 'user_ranks', purpose: '飞行等级' },
  { table: 'user_type_ratings', purpose: '机型授权' },
  { table: 'user_stats', purpose: '总飞行时长、有效飞行时长、积分、飞行次数、通过率' },
  { table: 'admin_roles', purpose: '管理员权限组' },
  { table: 'invitation_codes', purpose: '社区邀请码，配合 QQ 登录完成准入校验' },
  { table: 'membership_applications', purpose: 'QQ 登录后的社区成员申请与管理员审核' },
  { table: 'user_sessions', purpose: '普通登录与管理员二次登录会话' },
  { table: 'fleet_aircraft', purpose: '社区具体飞机' },
  { table: 'aircraft_models', purpose: '机型定义' },
  { table: 'liveries', purpose: '涂装定义' },
  { table: 'routes', purpose: '航线库' },
  { table: 'flight_schedules', purpose: '排班表' },
  { table: 'dispatches', purpose: '签派单' },
  { table: 'simbrief_ofps', purpose: 'SimBrief OFP 存档' },
  { table: 'acars_sessions', purpose: '一次 ACARS 飞行会话' },
  { table: 'telemetry_points', purpose: '飞行过程数据点' },
  { table: 'flight_events', purpose: '飞行事件' },
  { table: 'landing_reports', purpose: '落地报告' },
  { table: 'flight_evaluations', purpose: '飞行评价结果' },
  { table: 'score_rules', purpose: '评分规则' },
  { table: 'admin_audit_logs', purpose: '管理员操作日志' }
];

function emptyCounts(): CoreCounts {
  return {
    users: 0,
    aircraftModels: 0,
    fleetAircraft: 0,
    liveries: 0,
    routes: 0,
    flightSchedules: 0,
    dispatches: 0,
    acarsSessions: 0,
    telemetryPoints: 0,
    scoreRules: 0,
    adminAuditLogs: 0,
    invitationCodes: 0,
    membershipApplications: 0,
    userSessions: 0
  };
}

function upper(value: unknown, fallback = ''): string {
  return String(value ?? fallback).trim().toUpperCase();
}

function clean(value: unknown): string | undefined {
  const text = String(value ?? '').trim();
  return text || undefined;
}

function asDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function publicToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function hashPassword(password: string, salt = crypto.randomBytes(16).toString('hex'), iterations = 120_000): { passwordHash: string; salt: string; iterations: number } {
  const passwordHash = crypto.pbkdf2Sync(password, salt, iterations, 32, 'sha256').toString('hex');
  return { passwordHash, salt, iterations };
}

function verifyPassword(password: string, metadata: any): boolean {
  const salt = String(metadata?.salt || '');
  const expected = String(metadata?.passwordHash || '');
  const iterations = Number(metadata?.iterations || 120_000);
  if (!salt || !expected) return false;
  const actual = hashPassword(password, salt, iterations).passwordHash;
  return crypto.timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(expected, 'hex'));
}

function addDays(days: number): Date {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date;
}

const DISPATCH_CLAIM_OPEN_BEFORE_MINUTES = 3 * 60;

function assertDispatchClaimWindow(plannedDepartureAt: Date | null | undefined): void {
  if (!plannedDepartureAt) return;
  const openAt = new Date(plannedDepartureAt.getTime() - DISPATCH_CLAIM_OPEN_BEFORE_MINUTES * 60_000);
  if (Date.now() < openAt.getTime()) {
    throw new Error(`该航班起飞前 3 小时才开放领取。开放时间：${openAt.toISOString()}`);
  }
}

function normalizeAircraftTypeList(input: unknown, fallback?: string): string[] {
  const raw = Array.isArray(input) ? input : String(input || fallback || '').split(/[,\s，、]+/);
  return Array.from(new Set(raw.map(item => upper(item)).filter(Boolean)));
}

function stringListFromInput(input: unknown): string[] | undefined {
  if (input === undefined || input === null) return undefined;
  let raw: unknown[];
  if (Array.isArray(input)) {
    raw = input;
  } else if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      raw = Array.isArray(parsed) ? parsed : [trimmed];
    } catch {
      raw = trimmed.split(/[\n,，、;；]+/);
    }
  } else {
    raw = [input];
  }
  return Array.from(new Set(raw.map(item => String(item ?? '').trim()).filter(Boolean)));
}

function serializeUser(user: any): any {
  const roles = (user.adminRoles || []).map((entry: any) => entry.role).filter(Boolean);
  return {
    id: user.id,
    callsign: user.callsign,
    email: user.email,
    studentId: user.studentId,
    status: user.status,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    profile: user.profile,
    ranks: user.ranks || [],
    typeRatings: user.typeRatings || [],
    stats: user.stats || null,
    adminRoles: roles,
    isAdmin: roles.length > 0
  };
}

function jsonSnapshot(value: unknown): any {
  return JSON.parse(JSON.stringify(value));
}

function dispatchToLegacy(dispatch: any): any {
  const briefing = dispatch.planningJson && typeof dispatch.planningJson === 'object' && Object.keys(dispatch.planningJson).length > 0
    ? dispatch.planningJson
    : null;
  return {
    id: dispatch.legacyId || dispatch.id,
    dbId: dispatch.id,
    callsign: dispatch.callsign,
    flightNumber: dispatch.flightNumber || dispatch.callsign,
    scheduleId: dispatch.scheduleId,
    dep: dispatch.dep,
    arr: dispatch.arr,
    aircraftType: dispatch.aircraftModel?.code || '',
    allowedAircraftTypes: (dispatch.schedule?.allowedAircraftModels || []).map((entry: any) => entry.aircraftModel?.code).filter(Boolean),
    route: dispatch.routeText,
    altitude: dispatch.cruiseAltitude || '',
    remarks: dispatch.remarks || '',
    releaseNumber: dispatch.releaseNumber || briefing?.releaseNumber || '',
    source: dispatch.source || 'local',
    plannedDepartureAt: dispatch.plannedDepartureAt,
    plannedArrivalAt: dispatch.plannedArrivalAt,
    expiresAt: dispatch.expiresAt,
    bookedAt: dispatch.bookedAt,
    dispatchedAt: dispatch.dispatchedAt,
    passengerCount: dispatch.passengerCount,
    cargoKg: dispatch.cargoKg,
    payloadKg: dispatch.payloadKg,
    zfwKg: dispatch.zfwKg,
    blockFuelKg: dispatch.blockFuelKg,
    tripFuelKg: dispatch.tripFuelKg,
    reserveFuelKg: dispatch.reserveFuelKg,
    alternateFuelKg: dispatch.alternateFuelKg,
    routeBrief: dispatch.routeJson,
    weather: dispatch.weatherJson,
    ofp: dispatch.ofpJson,
    briefing,
    status: dispatch.status,
    userId: dispatch.userId,
    user: dispatch.user ? serializeUser(dispatch.user) : null,
    aircraftModel: dispatch.aircraftModel,
    schedule: dispatch.schedule,
    createdAt: dispatch.createdAt,
    updatedAt: dispatch.updatedAt,
    releasedAt: dispatch.releasedAt
  };
}

class DisabledCoreDataService implements CoreDataService {
  async deleteFlightSchedule(_scheduleId: string, _adminUserId: string): Promise<unknown> {
    throw new Error('Core data service is disabled.');
  }

  constructor(private readonly reason: string, private readonly config: AppConfig) {}

  async status(): Promise<CoreDatabaseStatus> {
    return {
      enabled: this.config.enablePrisma,
      connected: false,
      provider: 'disabled',
      databaseUrl: redactDatabaseUrl(this.config.databaseUrl),
      error: this.reason
    };
  }

  async summary(): Promise<CoreSummary> {
    return { status: await this.status(), counts: emptyCounts(), models: MODEL_CATALOG };
  }

  async listUsers(): Promise<unknown[]> { return []; }
  async listAircraftModels(): Promise<unknown[]> { return []; }
  async listRoutes(): Promise<unknown[]> { return []; }
  async listFleetAircraft(): Promise<unknown[]> { return []; }
  async listFlightSchedules(): Promise<unknown[]> { return []; }
  async listDispatches(): Promise<unknown[]> { return []; }
  async listMembershipApplications(): Promise<unknown[]> { return []; }
  async listInvitationCodes(): Promise<unknown[]> { return []; }

  async createUser(): Promise<unknown> { throw new Error(this.reason); }
  async createAircraftModel(): Promise<unknown> { throw new Error(this.reason); }
  async updateAircraftModel(): Promise<unknown> { throw new Error(this.reason); }
  async createRoute(): Promise<unknown> { throw new Error(this.reason); }
  async createFleetAircraft(): Promise<unknown> { throw new Error(this.reason); }
  async updateFleetAircraft(): Promise<unknown> { throw new Error(this.reason); }
  async createFlightSchedule(): Promise<unknown> { throw new Error(this.reason); }
  async cancelFlightSchedule(): Promise<unknown> { throw new Error(this.reason); }
  



  async updateFlightScheduleRoute(): Promise<unknown> { throw new Error(this.reason); }
  async updateFlightScheduleAircraft(): Promise<unknown> { throw new Error(this.reason); }
  async selectFlightSchedule(): Promise<unknown> { throw new Error(this.reason); }
  async startMonitoringFlight(): Promise<unknown> { throw new Error(this.reason); }
  async completeMonitoringFlight(): Promise<unknown> { throw new Error(this.reason); }
  async markDispatchExecutionStarted(): Promise<unknown> { throw new Error(this.reason); }
  async markDispatchStartTimeout(): Promise<unknown> { throw new Error(this.reason); }
  async markDispatchMonitoringFinished(): Promise<unknown> { throw new Error(this.reason); }
  async createDispatch(): Promise<unknown> { throw new Error(this.reason); }
  async selectDispatch(): Promise<unknown> { throw new Error(this.reason); }
  async getDispatchPackage(): Promise<unknown> { throw new Error(this.reason); }
  async refreshDispatchBriefing(): Promise<unknown> { throw new Error(this.reason); }
  async importSimbriefToDispatch(): Promise<unknown> { throw new Error(this.reason); }
  async updateDispatchRoute(): Promise<unknown> { throw new Error(this.reason); }
  async cancelDispatchSelection(): Promise<unknown> { throw new Error(this.reason); }
  async qqLogin(): Promise<unknown> { throw new Error(this.reason); }
  async devQqLogin(): Promise<unknown> { throw new Error(this.reason); }
  async devQqRegister(): Promise<unknown> { throw new Error(this.reason); }
  async adminLogin(): Promise<unknown> { throw new Error(this.reason); }
  async getSession(): Promise<unknown | null> { return null; }
  async revokeSession(): Promise<void> {}
  async submitMembershipApplication(): Promise<unknown> { throw new Error(this.reason); }
  async approveMembershipApplication(): Promise<unknown> { throw new Error(this.reason); }
  async rejectMembershipApplication(): Promise<unknown> { throw new Error(this.reason); }
  async createInvitationCode(): Promise<unknown> { throw new Error(this.reason); }
  async updateMyProfile(): Promise<unknown> { throw new Error(this.reason); }
  async adminUpdateUser(): Promise<unknown> { throw new Error(this.reason); }
  async adminDeleteUser(): Promise<unknown> { throw new Error(this.reason); }
  async adminDeleteDispatch(): Promise<unknown> { throw new Error(this.reason); }
  async adminDeleteFleetAircraft(): Promise<unknown> { throw new Error(this.reason); }
  async adminDeleteAircraftModel(): Promise<unknown> { throw new Error(this.reason); }
  async recordManualDispatch(): Promise<void> {}
  async recordTelemetry(): Promise<void> {}
  async markAcarsSessionEnded(): Promise<void> {}
  async disconnect(): Promise<void> {}

  // Monitoring/profile extension stubs for disabled database mode.
  async listMyMonitoringRecords(..._args: any[]): Promise<unknown> { throw new Error(this.reason); }
  async listAllMonitoringRecords(..._args: any[]): Promise<unknown> { throw new Error(this.reason); }
  async getMonitoringRecord(..._args: any[]): Promise<unknown> { throw new Error(this.reason); }
  async submitFlightIncidentReport(..._args: any[]): Promise<unknown> { throw new Error(this.reason); }
  async adminReviewFlightIncidentReport(..._args: any[]): Promise<unknown> { throw new Error(this.reason); }
  async adminAdjustMonitoringScore(..._args: any[]): Promise<unknown> { throw new Error(this.reason); }
  async adminUpdateUserRank(..._args: any[]): Promise<unknown> { throw new Error(this.reason); }
  async adminUpdateUserTypeRatings(..._args: any[]): Promise<unknown> { throw new Error(this.reason); }
  async adminJumpseatUser(..._args: any[]): Promise<unknown> { throw new Error(this.reason); }
  async adminJumpseatAircraft(..._args: any[]): Promise<unknown> { throw new Error(this.reason); }

}

class PrismaCoreDataService implements CoreDataService {
  constructor(private readonly prisma: any, private readonly config: AppConfig) {}

  async updateFlightScheduleAircraft(scheduleId: string, input: any = {}, adminUserId?: string): Promise<unknown> {
    const aircraftModelId = input?.aircraftModelId ? String(input.aircraftModelId) : null;
    const aircraftType = String(input?.aircraftType || input?.aircraftCode || input?.code || '').trim().toUpperCase();
    const aircraftCodes = Array.isArray(input?.aircraftCodes)
      ? input.aircraftCodes.map((code: unknown) => String(code || '').trim().toUpperCase()).filter(Boolean)
      : [];

    const schedule = await this.prisma.flightSchedule.findUnique({
      where: { id: scheduleId },
      include: { route: true, aircraftModel: true }
    });

    if (!schedule) {
      throw new Error('Flight schedule not found.');
    }

    let selectedModel: any = null;

    if (aircraftModelId) {
      selectedModel = await this.prisma.aircraftModel.findUnique({ where: { id: aircraftModelId } });
    } else if (aircraftType) {
      selectedModel = await this.prisma.aircraftModel.findFirst({
        where: {
          OR: [
            { code: aircraftType },
            { icaoType: aircraftType }
          ]
        }
      });
    } else if (aircraftCodes.length > 0) {
      selectedModel = await this.prisma.aircraftModel.findFirst({
        where: {
          OR: [
            { code: { in: aircraftCodes } },
            { icaoType: { in: aircraftCodes } }
          ]
        }
      });
    }

    if ((aircraftModelId || aircraftType || aircraftCodes.length > 0) && !selectedModel) {
      throw new Error('Aircraft model not found.');
    }

    const updateData: any = {};
    if (selectedModel?.id) {
      updateData.aircraftModelId = selectedModel.id;
    }

    const updated = await this.prisma.flightSchedule.update({
      where: { id: scheduleId },
      data: updateData,
      include: { route: true, aircraftModel: true }
    });

    if (this.prisma.flightScheduleAllowedAircraft && aircraftCodes.length > 0) {
      const models = await this.prisma.aircraftModel.findMany({
        where: {
          OR: [
            { code: { in: aircraftCodes } },
            { icaoType: { in: aircraftCodes } }
          ]
        }
      });

      await this.prisma.flightScheduleAllowedAircraft.deleteMany({ where: { scheduleId } });
      if (models.length > 0) {
        await this.prisma.flightScheduleAllowedAircraft.createMany({
          data: models.map((model: any) => ({
            scheduleId,
            aircraftModelId: model.id
          })),
          skipDuplicates: true
        });
      }
    }

    return updated;
  }

  async startMonitoringFlight(userId: string, input: any = {}): Promise<unknown> {
    const dispatchId = input?.dispatchId ? String(input.dispatchId) : null;
    const sessionId = String(input?.sessionId || `mon_${Date.now()}_${Math.random().toString(16).slice(2)}`);

    let dispatch: any = null;
    if (dispatchId) {
      dispatch = await this.prisma.dispatch.findUnique({
        where: { id: dispatchId },
        include: { aircraftModel: true, route: true }
      });

      if (!dispatch) {
        throw new Error('Dispatch not found.');
      }

      if (userId && dispatch.userId && dispatch.userId !== userId) {
        throw new Error('Dispatch does not belong to current user.');
      }
    }

    const callsign = String(input?.callsign || dispatch?.callsign || dispatch?.flightNumber || sessionId);
    const dep = String(input?.dep || dispatch?.dep || '');
    const arr = String(input?.arr || dispatch?.arr || '');

    if (this.prisma.acarsSession) {
      const existing = await this.prisma.acarsSession.findUnique({ where: { sessionId } });
      if (existing) {
        return { ok: true, sessionId, status: existing.status, acarsSession: existing };
      }

      const acarsSession = await this.prisma.acarsSession.create({
        data: {
          sessionId,
          callsign,
          userId: userId || dispatch?.userId || null,
          dispatchId: dispatch?.id || dispatchId,
          aircraftModelId: dispatch?.aircraftModelId || null,
          dep,
          arr,
          status: 'ACTIVE',
          source: 'sky-monitor'
        }
      });

      if (dispatch?.id) {
        await this.prisma.dispatch.update({
          where: { id: dispatch.id },
          data: { status: 'ENROUTE' }
        }).catch(() => undefined);
      }

      return { ok: true, sessionId, status: 'STARTED', acarsSession };
    }

    return {
      ok: true,
      sessionId,
      status: 'STARTED',
      userId: userId || input?.userId || null,
      dispatchId,
      startedAt: new Date().toISOString()
    };
  }

  async completeMonitoringFlight(sessionId: string, input: any = {}, userId?: string): Promise<unknown> {
    const normalizedSessionId = String(sessionId || input?.sessionId || '').trim();
    if (!normalizedSessionId) {
      throw new Error('Monitoring session id is required.');
    }

    if (this.prisma.acarsSession) {
      const acarsSession = await this.prisma.acarsSession.findUnique({
        where: { sessionId: normalizedSessionId },
        include: { dispatch: true }
      });

      if (!acarsSession) {
        throw new Error('Monitoring session not found.');
      }

      if (userId && acarsSession.userId && acarsSession.userId !== userId) {
        throw new Error('Monitoring session does not belong to current user.');
      }

      const updated = await this.prisma.acarsSession.update({
        where: { sessionId: normalizedSessionId },
        data: {
          status: 'ENDED',
          endedAt: new Date(),
          lastSeenAt: new Date()
        }
      });

      if (acarsSession.dispatchId) {
        await this.prisma.dispatch.update({
          where: { id: acarsSession.dispatchId },
          data: { status: 'COMPLETED' }
        }).catch(() => undefined);
      }

      return {
        ok: true,
        sessionId: normalizedSessionId,
        status: 'COMPLETED',
        acarsSession: updated,
        summary: input?.summary || null
      };
    }

    return {
      ok: true,
      sessionId: normalizedSessionId,
      status: 'COMPLETED',
      userId: userId || input?.userId || null,
      completedAt: new Date().toISOString(),
      summary: input?.summary || null
    };
  }



  async status(): Promise<CoreDatabaseStatus> {
    return {
      enabled: true,
      connected: true,
      provider: 'postgresql/prisma',
      databaseUrl: redactDatabaseUrl(this.config.databaseUrl)
    };
  }

  async summary(): Promise<CoreSummary> {
    const counts = await this.counts();
    return { status: await this.status(), counts, models: MODEL_CATALOG };
  }

  private async counts(): Promise<CoreCounts> {
    const [users, aircraftModels, fleetAircraft, liveries, routes, flightSchedules, dispatches, acarsSessions, telemetryPoints, scoreRules, adminAuditLogs, invitationCodes, membershipApplications, userSessions] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.aircraftModel.count(),
      this.prisma.fleetAircraft.count(),
      this.prisma.livery.count(),
      this.prisma.route.count(),
      this.prisma.flightSchedule.count(),
      this.prisma.dispatch.count({ where: { status: { notIn: ['CANCELLED', 'EXPIRED', 'REJECTED'] } } }),
      this.prisma.acarsSession.count(),
      this.prisma.telemetryPoint.count(),
      this.prisma.scoreRule.count(),
      this.prisma.adminAuditLog.count(),
      this.prisma.invitationCode.count(),
      this.prisma.membershipApplication.count(),
      this.prisma.userSession.count()
    ]);
    return { users, aircraftModels, fleetAircraft, liveries, routes, flightSchedules, dispatches, acarsSessions, telemetryPoints, scoreRules, adminAuditLogs, invitationCodes, membershipApplications, userSessions };
  }

  private userInclude() {
    return {
      profile: true,
      stats: true,
      ranks: true,
      typeRatings: { include: { aircraftModel: true } },
      adminRoles: { include: { role: true } },
      membershipApplications: { orderBy: { createdAt: 'desc' }, take: 1, include: { invitationCode: true } }
    };
  }

  private async createSession(userId: string, scope: 'USER' | 'ADMIN', meta?: SessionMetaInput): Promise<string> {
    const token = publicToken();
    await this.prisma.userSession.create({
      data: {
        userId,
        tokenHash: hashToken(token),
        scope,
        userAgent: clean(meta?.userAgent),
        ip: clean(meta?.ip),
        expiresAt: addDays(this.config.sessionTtlDays)
      }
    });
    return token;
  }

  async getSession(token: string, scope?: 'USER' | 'ADMIN'): Promise<unknown | null> {
    const session = await this.prisma.userSession.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: { include: this.userInclude() } }
    });
    if (!session || session.revokedAt || session.expiresAt < new Date()) return null;
    if (scope && session.scope !== scope) return null;
    await this.prisma.userSession.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } });
    return { id: session.id, scope: session.scope, expiresAt: session.expiresAt, user: serializeUser(session.user) };
  }

  async revokeSession(token: string): Promise<void> {
    await this.prisma.userSession.updateMany({ where: { tokenHash: hashToken(token), revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async listUsers(): Promise<unknown[]> {
    const users = await this.prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: this.userInclude()
    });
    return users.map(serializeUser);
  }

  async createUser(input: CreateUserInput): Promise<unknown> {
    const callsign = input.callsign ? upper(input.callsign) : null;
    const displayName = String(input.displayName || callsign || '未命名成员').trim();
    const email = input.email?.trim() || undefined;
    const studentId = input.studentId?.trim() || undefined;

    if (!callsign && !email && !studentId) {
      throw new Error('callsign、email 或 studentId 至少需要提供一个。');
    }

    const where = callsign ? { callsign } : email ? { email } : { studentId };
    const user = await this.prisma.user.upsert({
      where,
      update: {
        status: 'ACTIVE',
        email,
        studentId,
        profile: {
          upsert: {
            update: {
              displayName,
              qqNumber: input.qqNumber?.trim() || undefined,
              department: input.department?.trim() || undefined
            },
            create: {
              displayName,
              qqNumber: input.qqNumber?.trim() || undefined,
              department: input.department?.trim() || undefined
            }
          }
        },
        stats: { upsert: { update: {}, create: {} } }
      },
      create: {
        callsign,
        email,
        studentId,
        status: 'ACTIVE',
        profile: { create: { displayName, qqNumber: input.qqNumber?.trim() || undefined, department: input.department?.trim() || undefined } },
        stats: { create: {} }
      },
      include: this.userInclude()
    });
    return serializeUser(user);
  }

  private async findQqAccount(openId: string): Promise<any | null> {
    return this.prisma.userAuthAccount.findUnique({
      where: { provider_providerUserId: { provider: 'QQ', providerUserId: openId } },
      include: { user: { include: this.userInclude() } }
    });
  }

  private async validateInvitationForRegistration(codeInput: string): Promise<any> {
    const code = upper(codeInput);
    if (!code) throw new Error('注册邀请码不能为空。');
    const invitation = await this.prisma.invitationCode.findUnique({ where: { code } });
    if (!invitation || invitation.disabled) throw new Error('邀请码无效或已停用。');
    if (invitation.expiresAt && invitation.expiresAt < new Date()) throw new Error('邀请码已过期。');
    if (invitation.maxUses !== null && invitation.maxUses !== undefined && invitation.usedCount >= invitation.maxUses) {
      throw new Error('邀请码使用次数已满。');
    }
    return invitation;
  }

  async qqLogin(profile: QqProfileInput, meta?: SessionMetaInput): Promise<unknown> {
    const openId = clean(profile.openId);
    if (!openId) throw new Error('QQ OpenID 缺失，无法登录。');

    const displayName = clean(profile.nickname) || `QQ 用户 ${openId.slice(0, 6)}`;
    const existingAccount = await this.findQqAccount(openId);
    if (!existingAccount) {
      throw new Error('这个 QQ 身份尚未注册。请先使用“注册新账号”并填写邀请码。');
    }

    const user = await this.prisma.user.update({
      where: { id: existingAccount.userId },
      data: {
        profile: {
          upsert: {
            update: {
              avatarUrl: clean(profile.avatarUrl),
              qqNumber: clean(profile.qqNumber) || existingAccount.user.profile?.qqNumber || undefined
            },
            create: { displayName, avatarUrl: clean(profile.avatarUrl), qqNumber: clean(profile.qqNumber) }
          }
        },
        authAccounts: {
          update: {
            where: { id: existingAccount.id },
            data: { username: displayName, metadata: { nickname: displayName, avatarUrl: profile.avatarUrl, raw: profile.raw } }
          }
        }
      },
      include: this.userInclude()
    });

    const token = await this.createSession(user.id, 'USER', meta);
    return { token, user: serializeUser(user), registered: true };
  }

  async devQqLogin(profile: QqProfileInput, meta?: SessionMetaInput): Promise<unknown> {
    return this.qqLogin({ ...profile, raw: { dev: true, ...(typeof profile.raw === 'object' && profile.raw ? profile.raw as object : {}) } }, meta);
  }

  async devQqRegister(input: DevQqRegisterInput, meta?: SessionMetaInput): Promise<unknown> {
    const openId = clean(input.openId);
    if (!openId) throw new Error('本地模拟 QQ OpenID 不能为空。');
    const invitation = await this.validateInvitationForRegistration(input.invitationCode);
    const existingAccount = await this.findQqAccount(openId);
    if (existingAccount) {
      return this.devQqLogin(input, meta);
    }

    const callsign = input.callsign ? upper(input.callsign) : null;
    if (callsign) {
      const existingCallsign = await this.prisma.user.findUnique({ where: { callsign } });
      if (existingCallsign) throw new Error('这个呼号已被其他成员使用。');
    }

    const displayName = clean(input.displayName) || clean(input.nickname) || callsign || `SKY 成员 ${openId.slice(0, 6)}`;
    const user = await this.prisma.$transaction(async (tx: any) => {
      const created = await tx.user.create({
        data: {
          status: 'ACTIVE',
          callsign,
          email: clean(input.email),
          profile: {
            create: {
              displayName,
              avatarUrl: clean(input.avatarUrl),
              qqNumber: clean(input.qqNumber),
              department: clean(input.department) || '模拟飞行社区'
            }
          },
          stats: { create: {} },
          authAccounts: {
            create: {
              provider: 'QQ',
              providerUserId: openId,
              username: displayName,
              metadata: { nickname: clean(input.nickname) || displayName, avatarUrl: input.avatarUrl, raw: { dev: true, registeredByInvitation: invitation.code } }
            }
          }
        },
        include: this.userInclude()
      });
      await tx.invitationCode.update({ where: { id: invitation.id }, data: { usedCount: { increment: 1 } } });
      await tx.adminAuditLog.create({
        data: { action: 'auth.dev-register', targetType: 'user', targetId: created.id, afterJson: { userId: created.id, openId, invitationCode: invitation.code } }
      });
      return created;
    });

    const token = await this.createSession(user.id, 'USER', meta);
    return { token, user: serializeUser(user), registered: true };
  }

  async adminLogin(input: AdminLoginInput, meta?: SessionMetaInput, userId?: string): Promise<unknown> {
    const username = clean(input.username);
    const password = String(input.password || '');
    if (!username || !password) throw new Error('管理员用户名和密码不能为空。');
    if (!userId) throw new Error('请先完成普通用户登录，再进行管理员二次验证。');

    const currentUser = await this.prisma.user.findUnique({ where: { id: userId }, include: this.userInclude() });
    if (!currentUser) throw new Error('当前登录用户不存在，请重新登录。');
    if (currentUser.status !== 'ACTIVE') throw new Error('当前用户不是正式成员，不能进入管理员模式。');

    const account = await this.prisma.userAuthAccount.findUnique({
      where: { provider_providerUserId: { provider: 'ADMIN', providerUserId: username } },
      include: { user: { include: this.userInclude() } }
    });
    if (!account || !verifyPassword(password, account.metadata)) throw new Error('管理员账号或密码错误。');

    const sourceRoleIds = (account.user.adminRoles || []).map((entry: any) => entry.roleId).filter(Boolean);
    if (sourceRoleIds.length === 0 && !currentUser.adminRoles?.length) {
      throw new Error('该管理员凭据没有绑定任何管理员权限。');
    }

    const shouldBindToCurrentUser = account.userId !== userId;
    if (shouldBindToCurrentUser || sourceRoleIds.length > 0) {
      await this.prisma.$transaction(async (tx: any) => {
        for (const roleId of sourceRoleIds) {
          await tx.userAdminRole.upsert({
            where: { userId_roleId: { userId, roleId } },
            update: {},
            create: { userId, roleId }
          });
        }
        if (shouldBindToCurrentUser) {
          await tx.userAuthAccount.update({ where: { id: account.id }, data: { userId } });
          await tx.adminAuditLog.create({
            data: {
              adminUserId: userId,
              action: 'admin.bind_current_user',
              targetType: 'user_auth_account',
              targetId: account.id,
              beforeJson: { previousUserId: account.userId, username },
              afterJson: { currentUserId: userId, username }
            }
          });
        }
      });
    }

    const freshUser = await this.prisma.user.findUnique({ where: { id: userId }, include: this.userInclude() });
    if (!freshUser?.adminRoles?.length) throw new Error('当前用户没有管理员权限。');
    const token = await this.createSession(userId, 'ADMIN', meta);
    return { token, user: serializeUser(freshUser), boundAdminIdentity: shouldBindToCurrentUser };
  }

  async submitMembershipApplication(userId: string, input: SubmitApplicationInput): Promise<unknown> {
    const code = upper(input.invitationCode);
    const displayName = clean(input.displayName);
    const callsign = input.callsign ? upper(input.callsign) : undefined;
    if (!code) throw new Error('邀请码不能为空。');

    const invitation = await this.prisma.invitationCode.findUnique({ where: { code } });
    if (!invitation || invitation.disabled) throw new Error('邀请码无效或已停用。');
    if (invitation.expiresAt && invitation.expiresAt < new Date()) throw new Error('邀请码已过期。');
    if (invitation.maxUses !== null && invitation.maxUses !== undefined && invitation.usedCount >= invitation.maxUses) {
      throw new Error('邀请码使用次数已满。');
    }

    if (callsign) {
      const existingCallsign = await this.prisma.user.findUnique({ where: { callsign } });
      if (existingCallsign && existingCallsign.id !== userId) throw new Error('这个呼号已被其他成员使用。');
    }

    const existingPending = await this.prisma.membershipApplication.findFirst({ where: { userId, status: 'PENDING' } });
    if (existingPending) throw new Error('你已有一个待审核申请，请等待管理员处理。');

    const application = await this.prisma.$transaction(async (tx: any) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          profile: {
            upsert: {
              update: {
                displayName: displayName || undefined,
                qqNumber: clean(input.qqNumber),
                department: clean(input.department)
              },
              create: { displayName: displayName || '未命名成员', qqNumber: clean(input.qqNumber), department: clean(input.department) }
            }
          }
        }
      });
      await tx.invitationCode.update({ where: { id: invitation.id }, data: { usedCount: { increment: 1 } } });
      return tx.membershipApplication.create({
        data: {
          userId,
          invitationCodeId: invitation.id,
          inviteCodeSnapshot: code,
          requestedCallsign: callsign,
          displayName: displayName,
          qqNumber: clean(input.qqNumber),
          department: clean(input.department),
          applicantNote: clean(input.applicantNote),
          status: 'PENDING'
        },
        include: { user: { include: this.userInclude() }, invitationCode: true }
      });
    });
    return application;
  }

  async listMembershipApplications(status?: string): Promise<unknown[]> {
    const normalized = upper(status || '');
    const where = normalized ? { status: normalized } : {};
    return this.prisma.membershipApplication.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { user: { include: this.userInclude() }, invitationCode: true, reviewer: { include: { profile: true } } }
    });
  }

  async approveMembershipApplication(applicationId: string, adminUserId: string, reviewerNote?: string): Promise<unknown> {
    const application = await this.prisma.membershipApplication.findUnique({ where: { id: applicationId }, include: { user: { include: this.userInclude() } } });
    if (!application) throw new Error('申请不存在。');
    if (application.status !== 'PENDING') throw new Error('该申请已经处理过。');

    const callsign = application.requestedCallsign ? upper(application.requestedCallsign) : undefined;
    if (callsign) {
      const existingCallsign = await this.prisma.user.findUnique({ where: { callsign } });
      if (existingCallsign && existingCallsign.id !== application.userId) throw new Error('这个呼号已被其他成员使用。');
    }

    const result = await this.prisma.$transaction(async (tx: any) => {
      const user = await tx.user.update({
        where: { id: application.userId },
        data: {
          status: 'ACTIVE',
          callsign,
          profile: {
            upsert: {
              update: {
                displayName: application.displayName || undefined,
                qqNumber: application.qqNumber || undefined,
                department: application.department || undefined
              },
              create: { displayName: application.displayName || callsign || 'SKY 成员', qqNumber: application.qqNumber || undefined, department: application.department || undefined }
            }
          }
        },
        include: this.userInclude()
      });
      const updatedApplication = await tx.membershipApplication.update({
        where: { id: applicationId },
        data: { status: 'APPROVED', reviewedByAdminId: adminUserId, reviewedAt: new Date(), reviewerNote: clean(reviewerNote) },
        include: { invitationCode: true }
      });
      await tx.adminAuditLog.create({
        data: { adminUserId, action: 'membership.approve', targetType: 'membership_application', targetId: applicationId, afterJson: updatedApplication }
      });
      return { application: updatedApplication, user: serializeUser(user) };
    });
    return result;
  }

  async rejectMembershipApplication(applicationId: string, adminUserId: string, reviewerNote?: string): Promise<unknown> {
    const application = await this.prisma.membershipApplication.update({
      where: { id: applicationId },
      data: { status: 'REJECTED', reviewedByAdminId: adminUserId, reviewedAt: new Date(), reviewerNote: clean(reviewerNote) },
      include: { user: { include: this.userInclude() }, invitationCode: true }
    });
    await this.prisma.adminAuditLog.create({
      data: { adminUserId, action: 'membership.reject', targetType: 'membership_application', targetId: applicationId, afterJson: application }
    });
    return application;
  }

  async listInvitationCodes(): Promise<unknown[]> {
    return this.prisma.invitationCode.findMany({ orderBy: { createdAt: 'desc' }, take: 100, include: { creator: { include: { profile: true } }, _count: { select: { applications: true } } } });
  }

  async createInvitationCode(input: CreateInvitationInput, adminUserId?: string): Promise<unknown> {
    const code = upper(input.code);
    if (!code) throw new Error('邀请码不能为空。');
    const expiresAt = input.expiresAt ? asDate(input.expiresAt) : null;
    const codeRecord = await this.prisma.invitationCode.upsert({
      where: { code },
      update: {
        description: clean(input.description),
        maxUses: Number.isFinite(input.maxUses as number) ? Number(input.maxUses) : null,
        expiresAt,
        disabled: false,
        createdByAdminId: adminUserId
      },
      create: {
        code,
        description: clean(input.description),
        maxUses: Number.isFinite(input.maxUses as number) ? Number(input.maxUses) : null,
        expiresAt,
        createdByAdminId: adminUserId
      }
    });
    if (adminUserId) {
      await this.prisma.adminAuditLog.create({ data: { adminUserId, action: 'invitation.upsert', targetType: 'invitation_code', targetId: codeRecord.id, afterJson: codeRecord } });
    }
    return codeRecord;
  }

  async updateMyProfile(userId: string, input: UpdateProfileInput): Promise<unknown> {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: {
        email: clean(input.email),
        profile: {
          upsert: {
            update: {
              displayName: clean(input.displayName),
              avatarUrl: clean(input.avatarUrl),
              qqNumber: clean(input.qqNumber),
              department: clean(input.department),
              bio: clean(input.bio)
            },
            create: {
              displayName: clean(input.displayName) || 'SKY 成员',
              avatarUrl: clean(input.avatarUrl),
              qqNumber: clean(input.qqNumber),
              department: clean(input.department),
              bio: clean(input.bio)
            }
          }
        }
      },
      include: this.userInclude()
    });
    return serializeUser(user);
  }

  async adminUpdateUser(userId: string, input: AdminUpdateUserInput, adminUserId: string): Promise<unknown> {
    const callsign = input.callsign ? upper(input.callsign) : undefined;
    const data: any = {
      email: clean(input.email),
      callsign,
      status: input.status,
      profile: {
        upsert: {
          update: {
            displayName: clean(input.displayName),
            avatarUrl: clean(input.avatarUrl),
            qqNumber: clean(input.qqNumber),
            department: clean(input.department),
            bio: clean(input.bio)
          },
          create: {
            displayName: clean(input.displayName) || callsign || 'SKY 成员',
            avatarUrl: clean(input.avatarUrl),
            qqNumber: clean(input.qqNumber),
            department: clean(input.department),
            bio: clean(input.bio)
          }
        }
      }
    };

    const user = await this.prisma.user.update({ where: { id: userId }, data, include: this.userInclude() });
    if (input.rankCode || input.rankName) {
      const code = upper(input.rankCode || 'STUDENT');
      await this.prisma.userRank.upsert({
        where: { userId_code: { userId, code } },
        update: { name: clean(input.rankName) || code },
        create: { userId, code, name: clean(input.rankName) || code }
      });
    }
    await this.prisma.adminAuditLog.create({ data: { adminUserId, action: 'user.update', targetType: 'user', targetId: userId, afterJson: user } });
    const fresh = await this.prisma.user.findUnique({ where: { id: userId }, include: this.userInclude() });
    return serializeUser(fresh);
  }


  async adminDeleteUser(userId: string, adminUserId: string): Promise<unknown> {
    if (userId === adminUserId) {
      throw new Error('不能删除当前正在使用的管理员账号，避免把自己锁在系统外。');
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: this.userInclude() });
    if (!user) throw new Error('成员不存在或已被删除。');
    const snapshot = jsonSnapshot(serializeUser(user));
    await this.prisma.$transaction(async (tx: any) => {
      await tx.user.delete({ where: { id: userId } });
      await tx.adminAuditLog.create({
        data: { adminUserId, action: 'user.delete', targetType: 'user', targetId: userId, beforeJson: snapshot }
      });
    });
    return { deleted: true, user: snapshot };
  }

  async listAircraftModels(): Promise<unknown[]> {
    return this.prisma.aircraftModel.findMany({ orderBy: { code: 'asc' }, take: 100, include: { _count: { select: { fleetAircraft: true, typeRatings: true } } } });
  }

  async createAircraftModel(input: CreateAircraftModelInput): Promise<unknown> {
    const validation = validateAircraftCode(input.code);
    const code = validation.normalized;
    if (!code) throw new Error('机型代码不能为空。');
    const data = {
      manufacturer: clean(input.manufacturer),
      name: clean(input.name) || code,
      category: clean(input.category) || 'airliner',
      icaoType: upper(input.icaoType || code),
      engineCount: Number.isFinite(input.engineCount) ? input.engineCount : undefined,
      allowed: input.allowed === undefined ? true : Boolean(input.allowed),
      msfsAtcType: clean(input.msfsAtcType)?.toUpperCase(),
      msfsAtcModel: clean(input.msfsAtcModel)?.toUpperCase(),
      msfsAliases: stringListFromInput(input.msfsAliases),
      msfsTitlePatterns: stringListFromInput(input.msfsTitlePatterns)
    };
    const aircraftModel = await this.prisma.aircraftModel.upsert({
      where: { code },
      update: data,
      create: { code, ...data }
    });
    return { ...aircraftModel, validationWarnings: validation.warnings };
  }


  async updateAircraftModel(aircraftModelId: string, input: UpdateAircraftModelInput, adminUserId: string): Promise<unknown> {
    const rawId = String(aircraftModelId || '').trim();
    const currentCode = upper(rawId);
    if (!rawId) throw new Error('机型 ID 或代码不能为空。');
    const aircraftModel = await this.prisma.aircraftModel.findFirst({
      where: { OR: [{ id: rawId }, { code: currentCode }] },
      include: { _count: { select: { fleetAircraft: true, typeRatings: true, schedules: true, dispatches: true, acarsSessions: true } } }
    });
    if (!aircraftModel) throw new Error('机型不存在或已被删除。');

    const data: Record<string, unknown> = {};
    let validationWarnings: string[] = [];
    const normalizedCode = input.code !== undefined ? validateAircraftCode(input.code).normalized : aircraftModel.code;
    if (input.code !== undefined) {
      const validation = validateAircraftCode(input.code || aircraftModel.code);
      validationWarnings = validation.warnings;
      if (!validation.normalized) throw new Error('机型代码不能为空。');
      data.code = validation.normalized;
    }
    if (input.manufacturer !== undefined) data.manufacturer = clean(input.manufacturer) || null;
    if (input.name !== undefined) data.name = clean(input.name) || normalizedCode;
    if (input.category !== undefined) data.category = clean(input.category) || 'airliner';
    if (input.icaoType !== undefined) data.icaoType = upper(input.icaoType || normalizedCode);
    if (input.engineCount !== undefined) {
      const count = Number(input.engineCount);
      data.engineCount = Number.isFinite(count) && count > 0 ? count : null;
    }
    if (input.allowed !== undefined) data.allowed = Boolean(input.allowed);
    if (input.msfsAtcType !== undefined) data.msfsAtcType = clean(input.msfsAtcType)?.toUpperCase() || null;
    if (input.msfsAtcModel !== undefined) data.msfsAtcModel = clean(input.msfsAtcModel)?.toUpperCase() || null;
    if (input.msfsAliases !== undefined) data.msfsAliases = stringListFromInput(input.msfsAliases);
    if (input.msfsTitlePatterns !== undefined) data.msfsTitlePatterns = stringListFromInput(input.msfsTitlePatterns);

    if (Object.keys(data).length === 0) {
      return { ...aircraftModel, validationWarnings };
    }

    const before = jsonSnapshot(aircraftModel);
    const updated = await this.prisma.$transaction(async (tx: any) => {
      const result = await tx.aircraftModel.update({
        where: { id: aircraftModel.id },
        data,
        include: { _count: { select: { fleetAircraft: true, typeRatings: true, schedules: true, dispatches: true, acarsSessions: true } } }
      });
      await tx.adminAuditLog.create({
        data: {
          adminUserId,
          action: 'aircraft_model.update',
          targetType: 'aircraft_model',
          targetId: aircraftModel.id,
          beforeJson: before,
          afterJson: jsonSnapshot(result)
        }
      });
      return result;
    });
    return { ...updated, validationWarnings };
  }

  async adminDeleteAircraftModel(aircraftModelId: string, adminUserId: string): Promise<unknown> {
    const rawId = String(aircraftModelId || '').trim();
    const code = upper(rawId);
    if (!rawId) throw new Error('机型 ID 或代码不能为空。');
    const aircraftModel = await this.prisma.aircraftModel.findFirst({
      where: { OR: [{ id: rawId }, { code }] },
      include: { fleetAircraft: true, liveries: true, _count: { select: { fleetAircraft: true, typeRatings: true, schedules: true, dispatches: true, acarsSessions: true } } }
    });
    if (!aircraftModel) throw new Error('机型不存在或已被删除。');
    const snapshot = jsonSnapshot(aircraftModel);
    await this.prisma.$transaction(async (tx: any) => {
      await tx.fleetAircraft.deleteMany({ where: { aircraftModelId: aircraftModel.id } });
      await tx.aircraftModel.delete({ where: { id: aircraftModel.id } });
      await tx.adminAuditLog.create({
        data: { adminUserId, action: 'aircraft_model.delete', targetType: 'aircraft_model', targetId: aircraftModel.id, beforeJson: snapshot }
      });
    });
    return { deleted: true, aircraftModel: snapshot };
  }

  async listRoutes(): Promise<unknown[]> {
    return this.prisma.route.findMany({ orderBy: { updatedAt: 'desc' }, take: 100, include: { _count: { select: { schedules: true, dispatches: true } } } });
  }

  async createRoute(input: CreateRouteInput): Promise<unknown> {
    const dep = upper(input.dep);
    const arr = upper(input.arr);
    if (!dep || !arr) throw new Error('dep 和 arr 不能为空。');
    const code = upper(input.code || `${dep}-${arr}`);
    return this.prisma.route.upsert({
      where: { code },
      update: {
        dep,
        arr,
        name: clean(input.name),
        distanceNm: Number.isFinite(input.distanceNm) ? input.distanceNm : undefined,
        defaultAltitude: clean(input.defaultAltitude),
        routeText: clean(input.routeText) || 'DCT',
        status: 'ACTIVE'
      },
      create: {
        code,
        dep,
        arr,
        name: clean(input.name),
        distanceNm: Number.isFinite(input.distanceNm) ? input.distanceNm : undefined,
        defaultAltitude: clean(input.defaultAltitude),
        routeText: clean(input.routeText) || 'DCT',
        status: 'ACTIVE'
      }
    });
  }

  async listFleetAircraft(): Promise<unknown[]> {
    return this.prisma.fleetAircraft.findMany({
      orderBy: { registration: 'asc' },
      take: 100,
      include: { aircraftModel: true, livery: true }
    });
  }

  async createFleetAircraft(input: CreateFleetAircraftInput): Promise<unknown> {
    const registration = upper(input.registration);
    const aircraftModelCode = upper(input.aircraftModelCode);
    if (!registration || !aircraftModelCode) throw new Error('registration 和 aircraftModelCode 不能为空。');
    const aircraftModel = await this.prisma.aircraftModel.upsert({
      where: { code: aircraftModelCode },
      update: {},
      create: { code: aircraftModelCode, name: aircraftModelCode, category: 'airliner', icaoType: aircraftModelCode, allowed: true }
    });

    return this.prisma.fleetAircraft.upsert({
      where: { registration },
      update: {
        tailNumber: null,
        aircraftModelId: aircraftModel.id,
        status: 'ACTIVE',
        remarks: clean(input.remarks)
      },
      create: {
        registration,
        tailNumber: null,
        aircraftModelId: aircraftModel.id,
        status: 'ACTIVE',
        remarks: clean(input.remarks)
      },
      include: { aircraftModel: true, livery: true }
    });
  }

  async updateFleetAircraft(fleetAircraftId: string, input: UpdateFleetAircraftInput, adminUserId?: string): Promise<unknown> {
    const rawId = String(fleetAircraftId || '').trim();
    const normalizedId = upper(rawId);
    const aircraft = await this.prisma.fleetAircraft.findFirst({
      where: {
        OR: [
          { id: rawId },
          { registration: normalizedId },
          { tailNumber: normalizedId || undefined }
        ].filter(Boolean)
      },
      include: { aircraftModel: true, livery: true }
    });
    if (!aircraft) throw new Error('机队飞机不存在或已被删除。');

    const registration = input.registration !== undefined ? upper(input.registration) : aircraft.registration;
    const aircraftModelCode = input.aircraftModelCode !== undefined ? upper(input.aircraftModelCode) : aircraft.aircraftModel?.code;
    if (!registration) throw new Error('飞机编号不能为空。');
    if (!aircraftModelCode) throw new Error('机型代码不能为空。');

    const aircraftModel = await this.prisma.aircraftModel.upsert({
      where: { code: aircraftModelCode },
      update: {},
      create: { code: aircraftModelCode, name: aircraftModelCode, category: 'airliner', icaoType: aircraftModelCode, allowed: true }
    });

    const before = jsonSnapshot(aircraft);
    const status = input.status !== undefined ? upper(input.status) : aircraft.status;
    const data: any = {
      registration,
      tailNumber: input.tailNumber === undefined ? aircraft.tailNumber : clean(input.tailNumber),
      aircraftModelId: aircraftModel.id,
      status,
      remarks: input.remarks === undefined ? aircraft.remarks : clean(input.remarks)
    };

    try {
      const updated = await this.prisma.fleetAircraft.update({
        where: { id: aircraft.id },
        data,
        include: { aircraftModel: true, livery: true }
      });
      if (adminUserId) {
        await this.prisma.adminAuditLog.create({
          data: { adminUserId, action: 'fleet_aircraft.update', targetType: 'fleet_aircraft', targetId: updated.id, beforeJson: before, afterJson: jsonSnapshot(updated) }
        });
      }
      return updated;
    } catch (error: any) {
      if (String(error?.code || '') === 'P2002') throw new Error(`飞机编号 ${registration} 已存在。`);
      throw error;
    }
  }

  async adminDeleteFleetAircraft(fleetAircraftId: string, adminUserId: string): Promise<unknown> {
    const rawId = String(fleetAircraftId || '').trim();
    const normalized = upper(rawId);
    const aircraft = await this.prisma.fleetAircraft.findFirst({
      where: {
        OR: [
          { id: rawId },
          { registration: normalized },
          { tailNumber: normalized || undefined }
        ].filter(Boolean)
      },
      include: { aircraftModel: true, livery: true }
    });
    if (!aircraft) throw new Error('机队飞机不存在或已被删除。');
    const snapshot = jsonSnapshot(aircraft);
    await this.prisma.$transaction(async (tx: any) => {
      await tx.fleetAircraft.delete({ where: { id: aircraft.id } });
      await tx.adminAuditLog.create({
        data: { adminUserId, action: 'fleet_aircraft.delete', targetType: 'fleet_aircraft', targetId: aircraft.id, beforeJson: snapshot }
      });
    });
    return { deleted: true, fleetAircraft: snapshot };
  }

  private async expireOverdueDispatches(): Promise<void> {
    const now = new Date();
    const expirableStatuses = ['DRAFT', 'PUBLISHED'];
    await this.prisma.dispatch.updateMany({
      where: { expiresAt: { lt: now }, userId: null, status: { in: expirableStatuses } },
      data: { status: 'EXPIRED', cancelReason: '自动取消：超过计划出发时间后允许领取窗口。' }
    });

    // 当前阶段还没有 ACARS/监控闭环确认玩家是否结束飞行，所以超过计划落地 12 小时后自动释放占用。
    const releaseCutoff = new Date(now.getTime() - 12 * 60 * 60 * 1000);
    const staleDispatches = await this.prisma.dispatch.findMany({
      where: {
        userId: { not: null },
        plannedArrivalAt: { lt: releaseCutoff },
        status: { in: ['BOOKED', 'DISPATCHED'] }
      },
      select: { id: true, scheduleId: true }
    });
    if (staleDispatches.length) {
      const dispatchIds = staleDispatches.map((dispatch: any) => dispatch.id);
      const scheduleIds = staleDispatches.map((dispatch: any) => dispatch.scheduleId).filter(Boolean);
      await this.prisma.dispatch.updateMany({
        where: { id: { in: dispatchIds } },
        data: {
          userId: null,
          status: 'EXPIRED',
          bookedAt: null,
          dispatchedAt: null,
          cancelReason: '自动释放：超过计划落地时间 12 小时，当前阶段尚未接入监控确认完成状态。'
        }
      });
      if (scheduleIds.length) {
        await this.prisma.flightSchedule.updateMany({
          where: { id: { in: scheduleIds }, plannedDepartureAt: { not: null } },
          data: { assignedUserId: null, status: 'EXPIRED' }
        });
      }
    }

    const schedules = await this.prisma.flightSchedule.findMany({
      where: { assignedUserId: null, plannedDepartureAt: { not: null }, status: { in: ['PUBLISHED', 'ACTIVE'] } },
      select: { id: true, plannedDepartureAt: true, cancelAfterMinutes: true }
    });
    const expiredIds = schedules
      .filter((schedule: any) => schedule.plannedDepartureAt && addMinutes(schedule.plannedDepartureAt, schedule.cancelAfterMinutes || 120).getTime() < now.getTime())
      .map((schedule: any) => schedule.id);
    if (expiredIds.length) {
      await this.prisma.flightSchedule.updateMany({ where: { id: { in: expiredIds } }, data: { status: 'EXPIRED' } });
      await this.prisma.dispatch.updateMany({ where: { scheduleId: { in: expiredIds }, userId: null, status: { in: expirableStatuses } }, data: { status: 'EXPIRED', cancelReason: '自动取消：超过计划出发时间后允许领取窗口。' } });
    }
  }

  private dispatchInclude() {
    return { user: { include: this.userInclude() }, aircraftModel: true, route: true, schedule: { include: { route: true, allowedAircraftModels: { include: { aircraftModel: true } } } } };
  }

  private async ensureAircraftModelByCode(codeInput: string, client: any = this.prisma): Promise<any> {
    const code = upper(codeInput || 'B738');
    return client.aircraftModel.upsert({
      where: { code },
      update: {},
      create: { code, name: code, category: 'airliner', icaoType: code, allowed: true }
    });
  }

  private async ensureAllowedAircraftModels(input: unknown, fallback?: string, client: any = this.prisma): Promise<any[]> {
    const codes = normalizeAircraftTypeList(input, fallback || 'B738');
    if (!codes.length) throw new Error('至少需要配置一个允许机型。');
    const models: any[] = [];
    for (const codeInput of codes) {
      const validation = validateAircraftCode(codeInput);
      if (!validation.normalized) continue;
      const model = await client.aircraftModel.upsert({
        where: { code: validation.normalized },
        update: {},
        create: { code: validation.normalized, name: validation.normalized, category: 'airliner', icaoType: validation.normalized, allowed: true }
      });
      models.push(model);
    }
    if (!models.length) throw new Error('允许机型列表无有效机型。');
    return models;
  }

  private async replaceScheduleAllowedAircraft(scheduleId: string, models: any[], client: any = this.prisma): Promise<void> {
    await client.flightScheduleAllowedAircraft.deleteMany({ where: { scheduleId } });
    await client.flightScheduleAllowedAircraft.createMany({
      data: models.map(model => ({ scheduleId, aircraftModelId: model.id })),
      skipDuplicates: true
    });
  }

  private resolveAllowedAircraftChoices(schedule: any): any[] {
    const allowed = (schedule.allowedAircraftModels || []).map((entry: any) => entry.aircraftModel).filter(Boolean);
    if (allowed.length) return allowed;
    return schedule.aircraftModel ? [schedule.aircraftModel] : [];
  }

  private async resolveSelectedAircraftForSchedule(schedule: any, requestedAircraftType?: unknown): Promise<any> {
    const choices = this.resolveAllowedAircraftChoices(schedule);
    if (!choices.length) throw new Error('该排班没有配置允许机型，请联系管理员。');
    const requested = upper(requestedAircraftType || choices[0].code || choices[0].icaoType);
    const selected = choices.find((model: any) => upper(model.code) === requested || upper(model.icaoType) === requested);
    if (!selected) throw new Error(`机型 ${requested} 不在该班次允许机型列表内：${choices.map((m: any) => m.code).join(', ')}`);
    return selected;
  }

  private async ensureRouteForPlan(input: { dep: string; arr: string; routeText?: string; cruiseAltitude?: string; distanceNm?: number; name?: string }, client: any = this.prisma): Promise<any> {
    const dep = normalizeIcao(input.dep);
    const arr = normalizeIcao(input.arr);
    const routeText = String(input.routeText || 'DCT').trim().toUpperCase();
    const routeHash = crypto.createHash('sha1').update(`${dep}-${arr}-${routeText}`).digest('hex').slice(0, 6).toUpperCase();
    const code = `${dep}-${arr}-${routeHash}`;
    return client.route.upsert({
      where: { code },
      update: { dep, arr, routeText, defaultAltitude: clean(input.cruiseAltitude), distanceNm: input.distanceNm ? Math.round(input.distanceNm) : undefined, status: 'ACTIVE' },
      create: { code, dep, arr, name: clean(input.name) || `${dep}-${arr} 签派航路`, routeText, defaultAltitude: clean(input.cruiseAltitude), distanceNm: input.distanceNm ? Math.round(input.distanceNm) : undefined, status: 'ACTIVE' }
    });
  }

  private async routeCandidatesForPair(dep: string, arr: string): Promise<string[]> {
    const routes = await this.prisma.route.findMany({
      where: { dep, arr, status: 'ACTIVE' },
      select: { routeText: true },
      orderBy: { updatedAt: 'desc' },
      take: 20
    });
    return routes.map((route: any) => String(route.routeText || '').trim().toUpperCase()).filter(Boolean);
  }

  private chooseAutoRoute(routeCandidates: string[]): string {
    if (!routeCandidates.length) return '';
    const index = Math.floor(Math.random() * routeCandidates.length);
    return routeCandidates[index] || '';
  }

  private normalizeWeekDays(value: unknown): number[] {
    return Array.isArray(value)
      ? Array.from(new Set(value.map(day => Number(day)).filter(day => Number.isInteger(day) && day >= 0 && day <= 6))).sort((a, b) => a - b)
      : [];
  }

  private parseUtcTime(value: unknown, fallback = '00:00'): { hour: number; minute: number; text: string } {
    const raw = String(value || fallback).trim();
    const match = raw.match(/^(\d{1,2}):(\d{2})$/);
    const hour = match ? Math.max(0, Math.min(23, Number(match[1]))) : 0;
    const minute = match ? Math.max(0, Math.min(59, Number(match[2]))) : 0;
    return { hour, minute, text: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}` };
  }

  private utcWeekStart(reference = new Date()): Date {
    const start = new Date(reference);
    start.setUTCHours(0, 0, 0, 0);
    const day = start.getUTCDay();
    const delta = day === 0 ? -6 : 1 - day;
    start.setUTCDate(start.getUTCDate() + delta);
    return start;
  }

  private makeOccurrenceKey(scheduleId: string, plannedDepartureAt: Date): string {
    return `${scheduleId}@${plannedDepartureAt.toISOString()}`;
  }

  private parseOccurrenceKey(key: unknown): { scheduleId: string; plannedDepartureAt: Date } | null {
    const raw = String(key || '').trim();
    const at = raw.indexOf('@');
    if (at <= 0) return null;
    const plannedDepartureAt = asDate(raw.slice(at + 1));
    if (!plannedDepartureAt) return null;
    return { scheduleId: raw.slice(0, at), plannedDepartureAt };
  }

  private weeklyDispatchLegacyId(schedule: any, plannedDepartureAt: Date): string {
    const flight = upper(schedule.flightNumber || schedule.callsign || 'SKY');
    const stamp = plannedDepartureAt.toISOString().slice(0, 16).replace(/[-:T]/g, '');
    return `${flight}-${String(schedule.id || '').slice(-6).toUpperCase()}-${stamp}`;
  }

  private isWeeklyTemplate(schedule: any): boolean {
    return !schedule.plannedDepartureAt && Array.isArray(schedule.daysOfWeek) && schedule.daysOfWeek.length > 0;
  }

  private occurrenceForWeeklySchedule(schedule: any, plannedDepartureAt: Date): { plannedDepartureAt: Date; plannedArrivalAt: Date; occurrenceKey: string } {
    const depTime = this.parseUtcTime(schedule.departureTime || '00:00');
    const arrTime = this.parseUtcTime(schedule.arrivalTime || schedule.departureTime || '00:00');
    const dep = new Date(plannedDepartureAt);
    dep.setUTCSeconds(0, 0);
    dep.setUTCHours(depTime.hour, depTime.minute, 0, 0);
    const arr = new Date(dep);
    arr.setUTCHours(arrTime.hour, arrTime.minute, 0, 0);
    if (arr.getTime() <= dep.getTime()) arr.setUTCDate(arr.getUTCDate() + 1);
    return { plannedDepartureAt: dep, plannedArrivalAt: arr, occurrenceKey: this.makeOccurrenceKey(schedule.id, dep) };
  }

  private expandWeeklySchedule(schedule: any, referenceDate = new Date()): any[] {
    if (!this.isWeeklyTemplate(schedule)) return [];
    const weekStart = this.utcWeekStart(referenceDate);
    const days = this.normalizeWeekDays(schedule.daysOfWeek);
    const dispatches = Array.isArray(schedule.dispatches) ? schedule.dispatches : [];
    return days.map(day => {
      const dep = new Date(weekStart);
      const offset = day === 0 ? 6 : day - 1;
      dep.setUTCDate(weekStart.getUTCDate() + offset);
      const occurrence = this.occurrenceForWeeklySchedule(schedule, dep);
      const legacyId = this.weeklyDispatchLegacyId(schedule, occurrence.plannedDepartureAt);
      const dispatch = dispatches.find((item: any) => item.legacyId === legacyId);
      return {
        ...schedule,
        id: occurrence.occurrenceKey,
        baseScheduleId: schedule.id,
        scheduleType: 'WEEKLY_OCCURRENCE',
        occurrenceKey: occurrence.occurrenceKey,
        plannedDepartureAt: occurrence.plannedDepartureAt,
        plannedArrivalAt: occurrence.plannedArrivalAt,
        assignedUserId: dispatch?.userId || null,
        assignedUser: dispatch?.user ? serializeUser(dispatch.user) : null,
        status: dispatch?.status || schedule.status,
        allowedAircraftTypes: this.resolveAllowedAircraftChoices(schedule).map((model: any) => model.code).filter(Boolean),
        dispatches: dispatch ? [dispatchToLegacy(dispatch)] : [],
        isWeekly: true
      };
    });
  }

  private minutesOfWeek(day: number, timeText: string): number {
    const time = this.parseUtcTime(timeText);
    const mondayBasedDay = day === 0 ? 6 : day - 1;
    return mondayBasedDay * 1440 + time.hour * 60 + time.minute;
  }

  private weeklyIntervals(days: number[], depTime: string, arrTime: string): Array<[number, number]> {
    return this.normalizeWeekDays(days).map(day => {
      const start = this.minutesOfWeek(day, depTime);
      let end = this.minutesOfWeek(day, arrTime);
      if (end <= start) end += 7 * 1440;
      return [start, end] as [number, number];
    });
  }

  private assertNoScheduleTimeConflict(outbound: Array<[number, number]>, inbound: Array<[number, number]>): void {
    const oneWeek = 7 * 1440;
    for (const [aStart, aEnd] of outbound) {
      for (const [bStartRaw, bEndRaw] of inbound) {
        for (const shift of [-oneWeek, 0, oneWeek]) {
          const bStart = bStartRaw + shift;
          const bEnd = bEndRaw + shift;
          if (aStart < bEnd && bStart < aEnd) {
            throw new Error('去程和返程计划时间发生冲突，请调整执行日或 UTC 时刻。');
          }
        }
      }
    }
  }

  private buildScheduleInstances(input: CreateFlightScheduleInput, firstDepartureAt: Date, firstArrivalAt: Date): Array<{ plannedDepartureAt: Date; plannedArrivalAt: Date; daysOfWeek: number[] }> {
    const weekStart = asDate((input as any).weekStartDate || null);
    const days = Array.isArray(input.daysOfWeek)
      ? input.daysOfWeek.map(day => Number(day)).filter(day => Number.isInteger(day) && day >= 0 && day <= 6)
      : [];
    if (!weekStart || days.length === 0) return [{ plannedDepartureAt: firstDepartureAt, plannedArrivalAt: firstArrivalAt, daysOfWeek: days }];

    const departureTime = String(input.departureTime || firstDepartureAt.toISOString().slice(11, 16));
    const arrivalTime = String(input.arrivalTime || firstArrivalAt.toISOString().slice(11, 16));
    const durationMinutes = Math.max(30, Math.round((firstArrivalAt.getTime() - firstDepartureAt.getTime()) / 60_000));
    const start = new Date(weekStart);
    start.setUTCHours(0, 0, 0, 0);

    return days.slice(0, 14).map(day => {
      const dep = new Date(start);
      dep.setUTCDate(start.getUTCDate() + day);
      const [depHour, depMinute] = departureTime.split(':').map(part => Number(part));
      dep.setUTCHours(Number.isFinite(depHour) ? depHour : 0, Number.isFinite(depMinute) ? depMinute : 0, 0, 0);
      const arr = new Date(dep.getTime() + durationMinutes * 60_000);
      const [arrHour, arrMinute] = arrivalTime.split(':').map(part => Number(part));
      if (Number.isFinite(arrHour) && Number.isFinite(arrMinute)) {
        const sameOrNextDay = new Date(dep);
        sameOrNextDay.setUTCHours(arrHour, arrMinute, 0, 0);
        if (sameOrNextDay.getTime() <= dep.getTime()) sameOrNextDay.setUTCDate(sameOrNextDay.getUTCDate() + 1);
        return { plannedDepartureAt: dep, plannedArrivalAt: sameOrNextDay, daysOfWeek: [day] };
      }
      return { plannedDepartureAt: dep, plannedArrivalAt: arr, daysOfWeek: [day] };
    });
  }

  private dispatchDataFromBriefing(briefing: any): Record<string, unknown> {
    return {
      releaseNumber: briefing.releaseNumber,
      routeJson: briefing.route,
      weatherJson: briefing.weather,
      ofpJson: briefing.ofp,
      planningJson: briefing,
      ofpText: briefing.ofp?.text,
      passengerCount: briefing.payload?.passengerCount,
      cargoKg: briefing.payload?.cargoKg,
      payloadKg: briefing.payload?.payloadKg,
      zfwKg: briefing.payload?.estimatedZfwKg,
      blockFuelKg: briefing.fuel?.blockFuelKg,
      tripFuelKg: briefing.fuel?.tripFuelKg,
      reserveFuelKg: briefing.fuel?.reserveFuelKg,
      alternateFuelKg: briefing.fuel?.alternateFuelKg
    };
  }

  private async findDispatchByAnyId(dispatchId: string): Promise<any | null> {
    const rawId = String(dispatchId || '').trim();
    const normalized = upper(rawId);
    if (!rawId) return null;

    // Database id and legacyId are unique per dispatch; flightNumber / callsign are reusable.
    // Always resolve exact identifiers first so a reused flight number cannot point at an old completed row.
    const byDatabaseId = await this.prisma.dispatch.findUnique({
      where: { id: rawId },
      include: this.dispatchInclude()
    }).catch(() => null);
    if (byDatabaseId) return byDatabaseId;

    const byLegacyId = await this.prisma.dispatch.findUnique({
      where: { legacyId: normalized },
      include: this.dispatchInclude()
    }).catch(() => null);
    if (byLegacyId) return byLegacyId;

    const numberWhere = { OR: [{ callsign: normalized }, { flightNumber: normalized }] };
    const reusable = await this.prisma.dispatch.findFirst({
      where: {
        ...numberWhere,
        status: { notIn: ['CANCELLED', 'EXPIRED', 'LANDED', 'SUBMITTED', 'APPROVED', 'COMPLETED', 'REJECTED'] }
      },
      orderBy: [{ plannedDepartureAt: 'desc' }, { updatedAt: 'desc' }, { createdAt: 'desc' }],
      include: this.dispatchInclude()
    });
    if (reusable) return reusable;

    return this.prisma.dispatch.findFirst({
      where: numberWhere,
      orderBy: [{ plannedDepartureAt: 'desc' }, { updatedAt: 'desc' }, { createdAt: 'desc' }],
      include: this.dispatchInclude()
    });
  }

  private assertDispatchAccess(dispatch: any, userId?: string, isAdmin = false): void {
    if (isAdmin) return;
    if (!userId) throw new Error('请先登录后查看签派包。');
    if (dispatch.userId && dispatch.userId !== userId) throw new Error('不能查看其他飞行员已领取的签派包。');
  }


  private assertDispatchOwnedOrAdmin(dispatch: any, userId?: string, isAdmin = false): void {
    if (isAdmin) return;
    if (!userId) throw new Error('请先登录。');
    if (!dispatch.userId || dispatch.userId !== userId) throw new Error('只能操作自己已领取的签派。');
  }

  private simbriefRequiredBriefing(input: { flightNumber: string; dep: string; arr: string; aircraftType: string; plannedDepartureAt?: Date | null; plannedArrivalAt?: Date | null; routeText?: string | null }): any {
    const routeText = String(input.routeText || 'DCT').trim().toUpperCase() || 'DCT';
    return {
      releaseNumber: '',
      flightNumber: input.flightNumber,
      dep: input.dep,
      arr: input.arr,
      aircraftType: input.aircraftType,
      planningMode: 'simbrief-required',
      generation: {
        mode: 'simbrief-required',
        generatedAt: new Date().toISOString(),
        variabilityNote: '管理员只发布排班；飞行员领取后必须导入通过校验的 SimBrief OFP 才形成正式签派。'
      },
      aircraftProfile: {
        source: 'schedule',
        code: input.aircraftType,
        note: '构型、燃油、载荷、ZFW/TOW/LDW 均等待 SimBrief OFP 导入。'
      },
      cruiseAltitude: '',
      routeText,
      route: { tokens: routeText.split(/\s+/).filter(Boolean), fixes: [], distanceNm: 0, estimatedEnrouteMinutes: 0, source: 'schedule-placeholder' },
      payload: { passengerCount: 0, cargoKg: 0, payloadKg: 0, estimatedZfwKg: 0, averagePassengerKg: 0 },
      fuel: { blockFuelKg: 0, tripFuelKg: 0, reserveFuelKg: 0, alternateFuelKg: 0, taxiFuelKg: 0, contingencyFuelKg: 0, enduranceMinutes: 0, source: 'simbrief-required' },
      weather: { generatedAt: new Date().toISOString(), provider: 'SimBrief after import / AWC airport METAR TAF', alternates: [], enroute: [], enrouteWinds: [], maps: [], notes: ['当前仅为排班占位。请领取后导入 SimBrief latest OFP；系统会校验机型、起降机场和计划出发时间。'] },
      ofp: { text: '当前航班已领取但尚未导入 SimBrief OFP。请在本页导入 SimBrief；通过校验后显示正式燃油、舱单、航路、navlog 和 OFP。', source: 'simbrief-required', generatedAt: new Date().toISOString(), limitations: ['本站不再使用本地估算燃油/载荷作为正式签派数据。'] }
    };
  }

  private assertSimbriefMatchesDispatch(dispatch: any, summary: any): void {
    const simDep = normalizeIcao(summary.origin);
    const simArr = normalizeIcao(summary.destination);
    if (!simDep || simDep !== dispatch.dep) throw new Error(`SimBrief 起飞机场 ${simDep || '(空)'} 与排班 ${dispatch.dep} 不一致，拒绝导入。`);
    if (!simArr || simArr !== dispatch.arr) throw new Error(`SimBrief 到达机场 ${simArr || '(空)'} 与排班 ${dispatch.arr} 不一致，拒绝导入。`);

    const expectedAircraft = this.aircraftCompareCode(dispatch.aircraftModel?.icaoType || dispatch.aircraftModel?.code || '');
    const actualAircraft = this.aircraftCompareCode(summary.aircraftType || '');
    if (expectedAircraft && actualAircraft && expectedAircraft !== actualAircraft) {
      throw new Error(`SimBrief 机型 ${summary.aircraftType || '(空)'} 与排班 ${dispatch.aircraftModel?.code || '(未指定)'} 不一致，拒绝导入。`);
    }

    const simDepartureAt = asDate(summary.scheduledDepartureAt || null);
    if (dispatch.plannedDepartureAt && simDepartureAt) {
      const diffMinutes = Math.abs(simDepartureAt.getTime() - dispatch.plannedDepartureAt.getTime()) / 60_000;
      if (diffMinutes > 60) {
        throw new Error(`SimBrief 计划出发时间与排班相差 ${Math.round(diffMinutes)} 分钟，超过 1 小时，拒绝导入。`);
      }
    }
  }

  private aircraftCompareCode(value: unknown): string {
    // Keep SimBrief aircraft comparison strict.
    // Do not normalize nearby variants such as B737 -> B738 or B773 -> B77W.
    return upper(value).replace(/[^A-Z0-9]/g, '');
  }

  async listFlightSchedules(options: { view?: string; date?: string } = {}): Promise<unknown[]> {
    await this.expireOverdueDispatches();
    const reference = asDate(options.date || null) || new Date();
    const schedules = await this.prisma.flightSchedule.findMany({
      orderBy: [{ plannedDepartureAt: 'asc' }, { updatedAt: 'desc' }],
      take: 200,
      include: { route: true, aircraftModel: true, allowedAircraftModels: { include: { aircraftModel: true } }, assignedUser: { include: this.userInclude() }, dispatches: { orderBy: { createdAt: 'desc' }, include: this.dispatchInclude() } }
    });
    const result: any[] = [];
    for (const schedule of schedules) {
      if (this.isWeeklyTemplate(schedule)) {
        result.push(...this.expandWeeklySchedule(schedule, reference));
      } else {
        const dispatches = Array.isArray(schedule.dispatches) ? schedule.dispatches : [];
        const hasFinishedExecution = dispatches.some((dispatch: any) => ['COMPLETED', 'APPROVED', 'SUBMITTED', 'REJECTED'].includes(upper(dispatch?.status)));
        if (['COMPLETED', 'APPROVED', 'SUBMITTED', 'REJECTED', 'EXPIRED'].includes(upper(schedule.status)) || hasFinishedExecution) {
          continue;
        }
        result.push({
          ...schedule,
          baseScheduleId: schedule.id,
          scheduleType: 'ONE_TIME',
          occurrenceKey: schedule.id,
          assignedUser: schedule.assignedUser ? serializeUser(schedule.assignedUser) : null,
          allowedAircraftTypes: this.resolveAllowedAircraftChoices(schedule).map((model: any) => model.code).filter(Boolean),
          dispatches: (schedule.dispatches || []).map(dispatchToLegacy),
          isWeekly: false
        });
      }
    }
    return result.sort((a, b) => new Date(a.plannedDepartureAt || 0).getTime() - new Date(b.plannedDepartureAt || 0).getTime());
  }

  private async createOneTimeSchedule(tx: any, input: CreateFlightScheduleInput, params: { flightNumber: string; dep: string; arr: string; aircraftModel: any; allowedAircraftModels?: any[]; plannedDepartureAt: Date; plannedArrivalAt: Date; cancelAfterMinutes: number; routeText: string; adminUserId?: string; remarks?: string }): Promise<{ schedule: any; dispatch: any }> {
    const route = await this.ensureRouteForPlan({ dep: params.dep, arr: params.arr, routeText: params.routeText, name: `${params.dep}-${params.arr} 公司航路` }, tx);
    const legacyId = `${params.flightNumber}-${params.plannedDepartureAt.toISOString().slice(0, 16).replace(/[-:T]/g, '')}`;
    const expiresAt = addMinutes(params.plannedDepartureAt, params.cancelAfterMinutes);
    const schedule = await tx.flightSchedule.create({
      data: {
        routeId: route.id,
        flightNumber: params.flightNumber,
        callsign: params.flightNumber,
        dep: params.dep,
        arr: params.arr,
        aircraftModelId: params.aircraftModel.id,
        plannedDepartureAt: params.plannedDepartureAt,
        plannedArrivalAt: params.plannedArrivalAt,
        cancelAfterMinutes: params.cancelAfterMinutes,
        minRankCode: clean(input.minRankCode),
        allowMultiCrew: Boolean(input.allowMultiCrew),
        remarks: clean(params.remarks ?? input.remarks),
        daysOfWeek: [],
        departureTime: params.plannedDepartureAt.toISOString().slice(11, 16),
        arrivalTime: params.plannedArrivalAt.toISOString().slice(11, 16),
        status: 'PUBLISHED'
      }
    });
    await this.replaceScheduleAllowedAircraft(schedule.id, params.allowedAircraftModels?.length ? params.allowedAircraftModels : [params.aircraftModel], tx);
    const placeholder = this.simbriefRequiredBriefing({ flightNumber: params.flightNumber, dep: params.dep, arr: params.arr, aircraftType: params.aircraftModel.code, plannedDepartureAt: params.plannedDepartureAt, plannedArrivalAt: params.plannedArrivalAt, routeText: params.routeText });
    const dispatch = await tx.dispatch.create({
      data: {
        legacyId,
        callsign: params.flightNumber,
        flightNumber: params.flightNumber,
        scheduleId: schedule.id,
        routeId: route.id,
        aircraftModelId: params.aircraftModel.id,
        dep: params.dep,
        arr: params.arr,
        routeText: params.routeText,
        cruiseAltitude: '',
        remarks: clean(params.remarks ?? input.remarks),
        plannedDepartureAt: params.plannedDepartureAt,
        plannedArrivalAt: params.plannedArrivalAt,
        expiresAt,
        source: 'schedule-pending-simbrief',
        status: 'PUBLISHED',
        planningJson: placeholder,
        routeJson: placeholder.route,
        weatherJson: placeholder.weather,
        ofpJson: placeholder.ofp,
        ofpText: placeholder.ofp.text
      },
      include: this.dispatchInclude()
    });
    if (params.adminUserId) await tx.adminAuditLog.create({ data: { adminUserId: params.adminUserId, action: 'schedule.create.one_time', targetType: 'flight_schedule', targetId: schedule.id, afterJson: { schedule, dispatch: dispatchToLegacy(dispatch), mode: 'one-time-simbrief-required' } } });
    return { schedule, dispatch };
  }

  private async createWeeklyTemplate(tx: any, input: CreateFlightScheduleInput, params: { flightNumber: string; dep: string; arr: string; aircraftModel: any; allowedAircraftModels?: any[]; daysOfWeek: number[]; departureTime: string; arrivalTime: string; cancelAfterMinutes: number; routeText: string; adminUserId?: string; remarks?: string }): Promise<any> {
    const route = await this.ensureRouteForPlan({ dep: params.dep, arr: params.arr, routeText: params.routeText, name: `${params.dep}-${params.arr} 公司航路` }, tx);
    const schedule = await tx.flightSchedule.create({
      data: {
        routeId: route.id,
        flightNumber: params.flightNumber,
        callsign: params.flightNumber,
        dep: params.dep,
        arr: params.arr,
        aircraftModelId: params.aircraftModel.id,
        plannedDepartureAt: null,
        plannedArrivalAt: null,
        cancelAfterMinutes: params.cancelAfterMinutes,
        minRankCode: clean(input.minRankCode),
        allowMultiCrew: Boolean(input.allowMultiCrew),
        remarks: clean(params.remarks ?? input.remarks),
        daysOfWeek: params.daysOfWeek,
        departureTime: params.departureTime,
        arrivalTime: params.arrivalTime,
        status: 'PUBLISHED'
      },
      include: { route: true, aircraftModel: true, allowedAircraftModels: { include: { aircraftModel: true } }, assignedUser: { include: this.userInclude() }, dispatches: { include: this.dispatchInclude() } }
    });
    await this.replaceScheduleAllowedAircraft(schedule.id, params.allowedAircraftModels?.length ? params.allowedAircraftModels : [params.aircraftModel], tx);
    if (params.adminUserId) await tx.adminAuditLog.create({ data: { adminUserId: params.adminUserId, action: 'schedule.create.weekly', targetType: 'flight_schedule', targetId: schedule.id, afterJson: { schedule, mode: 'weekly-template-simbrief-required' } } });
    return schedule;
  }

  async createFlightSchedule(input: CreateFlightScheduleInput, adminUserId?: string): Promise<unknown> {
    const dep = normalizeIcao(input.dep);
    const arr = normalizeIcao(input.arr);
    if (!dep || !arr) throw new Error('排班需要出发机场和到达机场。');
    const scheduleType = upper(input.scheduleType || '').includes('WEEK') || this.normalizeWeekDays(input.daysOfWeek).length > 0 ? 'WEEKLY' : 'ONE_TIME';
    const flightNumber = upper(input.flightNumber || input.callsign || `SKY${Date.now().toString().slice(-4)}`);
    const allowedAircraftModels = await this.ensureAllowedAircraftModels(input.aircraftTypes || input.allowedAircraftTypes || input.aircraftModelCodes || input.aircraftType, input.aircraftType || 'B738');
    const aircraftModel = allowedAircraftModels[0];
    const cancelAfterMinutes = Math.max(15, Math.min(24 * 60, Number(input.cancelAfterMinutes || 120)));
    const companyRouteText = String(input.routeText || 'DCT').trim().toUpperCase() || 'DCT';
    const returnEnabled = Boolean(input.returnEnabled || input.returnFlightNumber || input.returnDepartureTime || input.returnPlannedDepartureAt);
    const returnFlightNumber = upper(input.returnFlightNumber || `${flightNumber}R`);
    const returnRouteText = String(input.returnRouteText || companyRouteText || 'DCT').trim().toUpperCase() || 'DCT';

    const result = await this.prisma.$transaction(async (tx: any) => {
      const schedules: any[] = [];
      const dispatches: any[] = [];

      if (scheduleType === 'WEEKLY') {
        const daysOfWeek = this.normalizeWeekDays(input.daysOfWeek);
        if (!daysOfWeek.length) throw new Error('周计划排班至少需要选择一个执行日。');
        const depTime = this.parseUtcTime(input.departureTime, '00:00').text;
        const arrTime = this.parseUtcTime(input.arrivalTime, depTime).text;

        if (returnEnabled) {
          const returnDays = this.normalizeWeekDays(input.returnDaysOfWeek?.length ? input.returnDaysOfWeek : input.daysOfWeek);
          const returnDepTime = this.parseUtcTime(input.returnDepartureTime, arrTime).text;
          const returnArrTime = this.parseUtcTime(input.returnArrivalTime, depTime).text;
          this.assertNoScheduleTimeConflict(this.weeklyIntervals(daysOfWeek, depTime, arrTime), this.weeklyIntervals(returnDays, returnDepTime, returnArrTime));
          const outbound = await this.createWeeklyTemplate(tx, input, { flightNumber, dep, arr, aircraftModel, allowedAircraftModels, daysOfWeek, departureTime: depTime, arrivalTime: arrTime, cancelAfterMinutes, routeText: companyRouteText, adminUserId });
          const inbound = await this.createWeeklyTemplate(tx, input, { flightNumber: returnFlightNumber, dep: arr, arr: dep, aircraftModel, allowedAircraftModels, daysOfWeek: returnDays, departureTime: returnDepTime, arrivalTime: returnArrTime, cancelAfterMinutes, routeText: returnRouteText, adminUserId, remarks: clean(input.remarks) ? `${clean(input.remarks)}；返程` : '返程' });
          schedules.push(outbound, inbound);
        } else {
          schedules.push(await this.createWeeklyTemplate(tx, input, { flightNumber, dep, arr, aircraftModel, allowedAircraftModels, daysOfWeek, departureTime: depTime, arrivalTime: arrTime, cancelAfterMinutes, routeText: companyRouteText, adminUserId }));
        }
      } else {
        const firstDepartureAt = asDate(input.plannedDepartureAt || null) || new Date();
        const firstArrivalAt = asDate(input.plannedArrivalAt || null) || estimateScheduleArrival(dep, arr, aircraftModel.code, firstDepartureAt);
        if (returnEnabled) {
          const returnDepAt = asDate(input.returnPlannedDepartureAt || null);
          const returnArrAt = asDate(input.returnPlannedArrivalAt || null);
          if (!returnDepAt || !returnArrAt) throw new Error('单次返程需要填写返程预计出发和预计进港时间。');
          if (firstDepartureAt.getTime() < returnArrAt.getTime() && returnDepAt.getTime() < firstArrivalAt.getTime()) throw new Error('去程和返程计划时间发生冲突，请调整单次预计时刻。');
          const out = await this.createOneTimeSchedule(tx, input, { flightNumber, dep, arr, aircraftModel, allowedAircraftModels, plannedDepartureAt: firstDepartureAt, plannedArrivalAt: firstArrivalAt, cancelAfterMinutes, routeText: companyRouteText, adminUserId });
          const ret = await this.createOneTimeSchedule(tx, input, { flightNumber: returnFlightNumber, dep: arr, arr: dep, aircraftModel, allowedAircraftModels, plannedDepartureAt: returnDepAt, plannedArrivalAt: returnArrAt, cancelAfterMinutes, routeText: returnRouteText, adminUserId, remarks: clean(input.remarks) ? `${clean(input.remarks)}；返程` : '返程' });
          schedules.push(out.schedule, ret.schedule);
          dispatches.push(out.dispatch, ret.dispatch);
        } else {
          const out = await this.createOneTimeSchedule(tx, input, { flightNumber, dep, arr, aircraftModel, allowedAircraftModels, plannedDepartureAt: firstDepartureAt, plannedArrivalAt: firstArrivalAt, cancelAfterMinutes, routeText: companyRouteText, adminUserId });
          schedules.push(out.schedule);
          dispatches.push(out.dispatch);
        }
      }
      return { schedules, dispatches };
    });

    const dispatches = result.dispatches.map((dispatch: any) => dispatchToLegacy(dispatch));
    return { schedule: result.schedules[0], dispatch: dispatches[0] || null, schedules: result.schedules, dispatches, scheduleType };
  }

  async cancelFlightSchedule(scheduleId: string, adminUserId: string, reason = '管理员手动取消排班'): Promise<unknown> {
    const rawId = String(scheduleId || '').trim();
    const schedule = await this.prisma.flightSchedule.findFirst({ where: { OR: [{ id: rawId }, { flightNumber: upper(rawId) }] } });
    if (!schedule) throw new Error('排班不存在或已被删除。');
    
    const selectedAircraft = schedule.aircraftModel || null;
const result = await this.prisma.$transaction(async (tx: any) => {
      const updatedSchedule = await tx.flightSchedule.update({
        where: { id: schedule.id },
        data: { status: 'CANCELLED' }
      });
      await tx.dispatch.updateMany({
        where: { scheduleId: schedule.id, status: { notIn: ['COMPLETED', 'CANCELLED'] } },
        data: { status: 'CANCELLED', cancelReason: reason }
      });
      await tx.adminAuditLog.create({
        data: {
          adminUserId,
          action: 'schedule.cancel',
          targetType: 'flight_schedule',
          targetId: schedule.id,
          beforeJson: schedule,
          afterJson: { reason, mode: 'manual-cancel' }
        }
      });
      return updatedSchedule;
    });
    return { cancelled: true, schedule: result };
  }

  async deleteFlightSchedule(scheduleId: string, adminUserId: string): Promise<unknown> {
    const rawId = String(scheduleId || '').trim();
    const schedule = await this.prisma.flightSchedule.findFirst({
      where: { OR: [{ id: rawId }, { flightNumber: upper(rawId) }] },
      include: {
        dispatches: {
          include: {
            simbriefOfp: true,
            acarsSessions: { take: 1 }
          }
        },
        allowedAircraftModels: true
      }
    });
    if (!schedule) throw new Error('排班不存在或已被删除。');

    const dispatches = schedule.dispatches || [];
    const keepStatuses = ['BOOKED', 'DISPATCHED', 'ENROUTE', 'LANDED', 'SUBMITTED', 'APPROVED', 'REJECTED', 'COMPLETED'];
    const keepDispatches = dispatches.filter((dispatch: any) => Boolean(dispatch.userId) || keepStatuses.includes(String(dispatch.status || '').toUpperCase()) || (dispatch.acarsSessions || []).length > 0);
    const removeDispatches = dispatches.filter((dispatch: any) => !keepDispatches.some((kept: any) => kept.id === dispatch.id));

    const keptIds = keepDispatches.map((dispatch: any) => dispatch.id).filter(Boolean);
    const removableIds = removeDispatches.map((dispatch: any) => dispatch.id).filter(Boolean);

    const result = await this.prisma.$transaction(async (tx: any) => {
      const beforeJson = {
        id: schedule.id,
        flightNumber: schedule.flightNumber,
        dep: schedule.dep,
        arr: schedule.arr,
        status: schedule.status,
        keptDispatchCount: keptIds.length,
        removedPlaceholderDispatchCount: removableIds.length,
        deletePolicy: 'delete-schedule-preserve-player-dispatches'
      };

      if (removableIds.length > 0) {
        await tx.simbriefOfp.deleteMany({ where: { dispatchId: { in: removableIds } } }).catch(() => undefined);
        await tx.dispatch.deleteMany({ where: { id: { in: removableIds } } });
      }

      if (keptIds.length > 0) {
        await tx.dispatch.updateMany({
          where: { id: { in: keptIds } },
          data: { scheduleId: null }
        });
      }

      await tx.flightScheduleAllowedAircraft.deleteMany({ where: { scheduleId: schedule.id } }).catch(() => undefined);
      await tx.flightSchedule.delete({ where: { id: schedule.id } });
      await tx.adminAuditLog.create({
        data: {
          adminUserId,
          action: 'schedule.delete',
          targetType: 'flight_schedule',
          targetId: schedule.id,
          beforeJson,
          afterJson: {
            mode: 'hard-delete-schedule-preserve-dispatch-history',
            flightNumber: schedule.flightNumber,
            removedPlaceholderDispatchCount: removableIds.length,
            keptDispatchCount: keptIds.length
          }
        }
      });
      return beforeJson;
    });

    return {
      deleted: true,
      scheduleId: schedule.id,
      flightNumber: schedule.flightNumber,
      keptDispatchCount: keptIds.length,
      removedPlaceholderDispatchCount: removableIds.length,
      schedule: result
    };
  }


  async updateFlightScheduleRoute(scheduleId: string, input: { routeText?: string }, adminUserId: string): Promise<unknown> {
    const rawId = String(scheduleId || '').trim();
    const routeText = String(input.routeText || '').trim().toUpperCase();
    if (!routeText) throw new Error('公司航路不能为空。');
    const schedule = await this.prisma.flightSchedule.findFirst({
      where: { OR: [{ id: rawId }, { flightNumber: upper(rawId) }] },
      include: { route: true, aircraftModel: true, dispatches: { include: this.dispatchInclude() } }
    });
    if (!schedule) throw new Error('排班不存在或已被删除。');

    const route = await this.ensureRouteForPlan({
      dep: schedule.dep,
      arr: schedule.arr,
      routeText,
      cruiseAltitude: schedule.route?.defaultAltitude || undefined,
      name: `${schedule.dep}-${schedule.arr} 公司航路`
    });

    const result = await this.prisma.$transaction(async (tx: any) => {
      const beforeJson = {
        schedule,
        oldCompanyRoute: schedule.route?.routeText || '',
        newCompanyRoute: routeText
      };
      const updatedSchedule = await tx.flightSchedule.update({
        where: { id: schedule.id },
        data: { routeId: route.id },
        include: { route: true, aircraftModel: true, assignedUser: { include: this.userInclude() }, dispatches: { take: 3, orderBy: { createdAt: 'desc' }, include: this.dispatchInclude() } }
      });

      for (const dispatch of schedule.dispatches || []) {
        const source = String(dispatch.source || '').toLowerCase();
        // SimBrief 导入后的签派航路是飞行员当前 release 的权威航路，不能被公司航路覆盖。
        // 未导入 SimBrief 的占位签派、已领取但仍 pending 的签派，随排班公司航路同步更新，供飞行员复制到 SimBrief。
        if (source === 'simbrief' || source === 'simbrief-route-edited') continue;
        const placeholder = this.simbriefRequiredBriefing({
          flightNumber: dispatch.flightNumber || schedule.flightNumber,
          dep: schedule.dep,
          arr: schedule.arr,
          aircraftType: schedule.aircraftModel?.code || 'B738',
          plannedDepartureAt: dispatch.plannedDepartureAt || schedule.plannedDepartureAt,
          plannedArrivalAt: dispatch.plannedArrivalAt || schedule.plannedArrivalAt,
          routeText
        });
        placeholder.generation = {
          ...(placeholder.generation || {}),
          generatedAt: new Date().toISOString(),
          variabilityNote: '公司航路已由管理员按最新导航数据更新；飞行员可复制该航路到 SimBrief。SimBrief OFP 导入后仍会覆盖本站公司航路。'
        };
        placeholder.ofp.limitations = [
          '当前为排班公司航路占位，不包含正式燃油/载荷。请在 SimBrief 生成 OFP 后导入本站。',
          '若飞行员导入 SimBrief OFP，SimBrief 航路会覆盖公司航路作为本次签派航路。',
          ...(placeholder.ofp.limitations || [])
        ];
        await tx.dispatch.update({
          where: { id: dispatch.id },
          data: {
            routeId: route.id,
            routeText,
            routeJson: placeholder.route,
            planningJson: placeholder,
            weatherJson: placeholder.weather,
            ofpJson: placeholder.ofp,
            ofpText: placeholder.ofp.text
          }
        });
      }

      await tx.adminAuditLog.create({
        data: {
          adminUserId,
          action: 'schedule.route.update',
          targetType: 'flight_schedule',
          targetId: schedule.id,
          beforeJson,
          afterJson: { routeText, routeId: route.id, mode: 'company-route-update' }
        }
      });
      return updatedSchedule;
    });

    return {
      updated: true,
      schedule: {
        ...result,
        assignedUser: result.assignedUser ? serializeUser(result.assignedUser) : null,
        dispatches: (result.dispatches || []).map(dispatchToLegacy)
      }
    };
  }

  async selectFlightSchedule(scheduleId: string, userId: string, occurrence: { occurrenceKey?: string; plannedDepartureAt?: string; plannedArrivalAt?: string; aircraftType?: string } = {}): Promise<unknown> {
    await this.expireOverdueDispatches();
    const parsed = this.parseOccurrenceKey(occurrence.occurrenceKey || scheduleId);
    const rawId = String(parsed?.scheduleId || scheduleId || '').split('@')[0].trim();
    let schedule = await this.prisma.flightSchedule.findUnique({
      where: { id: rawId },
      include: { route: true, aircraftModel: true, allowedAircraftModels: { include: { aircraftModel: true } }, dispatches: { orderBy: { createdAt: 'asc' }, include: this.dispatchInclude() } }
    }).catch(() => null);
    if (!schedule) {
      const requestedDeparture = parsed?.plannedDepartureAt || asDate(occurrence.plannedDepartureAt || null);
      schedule = await this.prisma.flightSchedule.findFirst({
        where: {
          flightNumber: upper(rawId),
          status: { notIn: ['CANCELLED', 'EXPIRED', 'COMPLETED', 'ARCHIVED', 'SUSPENDED'] },
          ...(requestedDeparture ? {
            OR: [
              { plannedDepartureAt: null },
              { plannedDepartureAt: { gte: new Date(requestedDeparture.getTime() - 6 * 60 * 60 * 1000), lte: new Date(requestedDeparture.getTime() + 6 * 60 * 60 * 1000) } }
            ]
          } : {})
        },
        orderBy: [{ plannedDepartureAt: 'desc' }, { updatedAt: 'desc' }, { createdAt: 'desc' }],
        include: { route: true, aircraftModel: true, allowedAircraftModels: { include: { aircraftModel: true } }, dispatches: { orderBy: { createdAt: 'asc' }, include: this.dispatchInclude() } }
      });
    }
    if (!schedule) throw new Error('排班不存在。');
    if (['CANCELLED', 'EXPIRED', 'COMPLETED', 'ARCHIVED', 'SUSPENDED'].includes(schedule.status)) throw new Error(`排班状态为 ${schedule.status}，不能领取。`);

    if (this.isWeeklyTemplate(schedule)) {
      const requestedDeparture = parsed?.plannedDepartureAt || asDate(occurrence.plannedDepartureAt || null);
      if (!requestedDeparture) throw new Error('周计划排班需要指定本次执行日期。');
      const occurrencePlan = this.occurrenceForWeeklySchedule(schedule, requestedDeparture);
      const scheduleDays = this.normalizeWeekDays(schedule.daysOfWeek);
      if (!scheduleDays.includes(occurrencePlan.plannedDepartureAt.getUTCDay())) throw new Error('所选日期不在该周计划执行日内。');
      const expiresAt = addMinutes(occurrencePlan.plannedDepartureAt, schedule.cancelAfterMinutes || 120);
      assertDispatchClaimWindow(occurrencePlan.plannedDepartureAt);
      if (expiresAt.getTime() < Date.now()) throw new Error('该周计划班次已超过计划出发后的领取窗口，不能领取。');
      const legacyId = this.weeklyDispatchLegacyId(schedule, occurrencePlan.plannedDepartureAt);
      const existing = await this.prisma.dispatch.findFirst({ where: { legacyId }, include: this.dispatchInclude() });
      if (existing && ['COMPLETED', 'APPROVED', 'SUBMITTED', 'REJECTED', 'ENROUTE', 'LANDED'].includes(upper(existing.status))) throw new Error('该周计划班次本次 occurrence 已经开始、完成或提交，下一次班次开放前不能再次领取。');
      if (existing?.userId && existing.userId !== userId) throw new Error('该班次已被其他飞行员领取。');
      const selectedAircraft = await this.resolveSelectedAircraftForSchedule(schedule, occurrence.aircraftType);
      const routeText = schedule.route?.routeText || 'DCT';
      const placeholder = this.simbriefRequiredBriefing({
        flightNumber: schedule.flightNumber,
        dep: schedule.dep,
        arr: schedule.arr,
        aircraftType: schedule.aircraftModel?.code || 'B738',
        plannedDepartureAt: occurrencePlan.plannedDepartureAt,
        plannedArrivalAt: occurrencePlan.plannedArrivalAt,
        routeText
      });
      const dispatch = existing
        ? await this.prisma.$transaction(async (tx: any) => {
            await tx.simbriefOfp.deleteMany({ where: { dispatchId: existing.id } }).catch(() => undefined);
            return tx.dispatch.update({
              where: { id: existing.id },
              data: {
                userId,
                aircraftModelId: selectedAircraft.id,
                status: 'BOOKED',
                bookedAt: new Date(),
                releasedAt: new Date(),
                dispatchedAt: null,
                expiresAt,
                source: 'weekly-schedule-pending-simbrief',
                routeId: schedule.routeId,
                routeText,
                cruiseAltitude: '',
                releaseNumber: null,
                passengerCount: null,
                cargoKg: null,
                payloadKg: null,
                zfwKg: null,
                blockFuelKg: null,
                tripFuelKg: null,
                reserveFuelKg: null,
                alternateFuelKg: null,
                planningJson: placeholder,
                routeJson: placeholder.route,
                weatherJson: placeholder.weather,
                ofpJson: placeholder.ofp,
                ofpText: placeholder.ofp.text
              },
              include: this.dispatchInclude()
            });
          })
        : await this.prisma.dispatch.create({
            data: {
              legacyId,
              callsign: schedule.flightNumber,
              flightNumber: schedule.flightNumber,
              scheduleId: schedule.id,
              routeId: schedule.routeId,
              aircraftModelId: selectedAircraft.id,
              dep: schedule.dep,
              arr: schedule.arr,
              routeText,
              cruiseAltitude: '',
              remarks: clean(schedule.remarks),
              plannedDepartureAt: occurrencePlan.plannedDepartureAt,
              plannedArrivalAt: occurrencePlan.plannedArrivalAt,
              expiresAt,
              userId,
              source: 'weekly-schedule-pending-simbrief',
              status: 'BOOKED',
              bookedAt: new Date(),
              releasedAt: new Date(),
              planningJson: placeholder,
              routeJson: placeholder.route,
              weatherJson: placeholder.weather,
              ofpJson: placeholder.ofp,
              ofpText: placeholder.ofp.text
            },
            include: this.dispatchInclude()
          });
      return dispatchToLegacy(dispatch);
    }

    if (schedule.assignedUserId && schedule.assignedUserId !== userId) throw new Error('该排班已被其他飞行员领取。');
    const plannedDepartureAt = schedule.plannedDepartureAt ? new Date(schedule.plannedDepartureAt) : null;
    assertDispatchClaimWindow(plannedDepartureAt);
    const expiresAt = plannedDepartureAt ? addMinutes(plannedDepartureAt, schedule.cancelAfterMinutes || 120) : null;
    if (expiresAt && expiresAt.getTime() < Date.now()) {
      await this.prisma.$transaction(async (tx: any) => {
        await tx.flightSchedule.update({ where: { id: schedule.id }, data: { status: 'EXPIRED' } });
        await tx.dispatch.updateMany({ where: { scheduleId: schedule.id, status: { notIn: ['COMPLETED', 'CANCELLED'] } }, data: { status: 'EXPIRED', cancelReason: '自动取消：已超过领取时限。' } });
      });
      throw new Error('该航班已超过计划出发后的领取窗口，签派已自动取消。');
    }
    const dispatch = schedule.dispatches?.[0];
    if (!dispatch) throw new Error('该排班尚未生成签派占位记录，请联系管理员重新发布。');
    const selectedAircraft = await this.resolveSelectedAircraftForSchedule(schedule, occurrence.aircraftType);
    if (dispatch.aircraftModelId !== selectedAircraft.id) {
      await this.prisma.dispatch.update({ where: { id: dispatch.id }, data: { aircraftModelId: selectedAircraft.id } });
    }
    return this.selectDispatch(dispatch.id, userId);
  }

  async listDispatches(): Promise<unknown[]> {
    await this.expireOverdueDispatches();
    const dispatches = await this.prisma.dispatch.findMany({
      orderBy: [{ plannedDepartureAt: 'asc' }, { updatedAt: 'desc' }],
      take: 100,
      include: this.dispatchInclude()
    });
    return dispatches.map(dispatchToLegacy);
  }

  async createDispatch(input: Partial<DispatchRecord>, adminUserId?: string): Promise<unknown> {
    const now = new Date().toISOString();
    const callsign = upper((input as any).callsign || (input as any).flightNumber || `SKY${Date.now().toString().slice(-4)}`);
    const dep = normalizeIcao((input as any).dep || (input as any).origin);
    const arr = normalizeIcao((input as any).arr || (input as any).destination);
    if (!callsign || !dep || !arr) throw new Error('航班号、出发机场和到达机场不能为空。');

    const aircraftModel = await this.ensureAircraftModelByCode((input as any).aircraftType || (input as any).type || 'B738');
    const routeText = String((input as any).route || (input as any).routeText || 'DCT').trim().toUpperCase();
    const plannedDepartureAt = asDate((input as any).plannedDepartureAt || null);
    const plannedArrivalAt = asDate((input as any).plannedArrivalAt || null);
    const briefing = await buildDispatchBriefing({
      flightNumber: callsign,
      callsign,
      dep,
      arr,
      aircraftType: aircraftModel.code,
      routeText,
      cruiseAltitude: String((input as any).altitude || (input as any).cruiseAltitude || ''),
      plannedDepartureAt,
      plannedArrivalAt,
      passengerCount: (input as any).passengerCount,
      cargoKg: (input as any).cargoKg,
      costIndex: (input as any).costIndex,
      remarks: (input as any).remarks
    });
    const route = await this.ensureRouteForPlan({ dep, arr, routeText, cruiseAltitude: briefing.cruiseAltitude, distanceNm: briefing.route.distanceNm });
    const legacyId = upper((input as any).id || callsign);
    const expiresAt = plannedDepartureAt ? addMinutes(plannedDepartureAt, parseNumber((input as any).cancelAfterMinutes, 120)) : null;
    const status = (input as any).status === 'DRAFT' ? 'DRAFT' : 'PUBLISHED';

    const dispatch = await this.prisma.dispatch.upsert({
      where: { legacyId },
      update: {
        callsign,
        flightNumber: callsign,
        dep,
        arr,
        routeId: route.id,
        routeText,
        cruiseAltitude: briefing.cruiseAltitude,
        remarks: String((input as any).remarks || ''),
        aircraftModelId: aircraftModel.id,
        plannedDepartureAt,
        plannedArrivalAt,
        expiresAt,
        source: 'local',
        status,
        ...this.dispatchDataFromBriefing(briefing)
      },
      create: {
        legacyId,
        callsign,
        flightNumber: callsign,
        dep,
        arr,
        routeId: route.id,
        routeText,
        cruiseAltitude: briefing.cruiseAltitude,
        remarks: String((input as any).remarks || ''),
        aircraftModelId: aircraftModel.id,
        plannedDepartureAt,
        plannedArrivalAt,
        expiresAt,
        source: 'local',
        status,
        createdAt: asDate((input as any).createdAt) || new Date(now),
        ...this.dispatchDataFromBriefing(briefing)
      },
      include: this.dispatchInclude()
    });
    if (adminUserId) await this.prisma.adminAuditLog.create({ data: { adminUserId, action: 'dispatch.upsert', targetType: 'dispatch', targetId: dispatch.id, afterJson: dispatchToLegacy(dispatch) } });
    return dispatchToLegacy(dispatch);
  }

  async selectDispatch(dispatchId: string, userId: string): Promise<unknown> {
    await this.expireOverdueDispatches();
    const current = await this.findDispatchByAnyId(dispatchId);
    if (!current) throw new Error('签派不存在。');
    if (['CANCELLED', 'EXPIRED', 'COMPLETED', 'APPROVED', 'REJECTED', 'ENROUTE', 'LANDED', 'SUBMITTED'].includes(upper(current.status))) throw new Error(`签派状态为 ${current.status}，不能领取。`);
    if (isDispatchExpired(current.expiresAt)) {
      await this.prisma.dispatch.update({ where: { id: current.id }, data: { status: 'EXPIRED', cancelReason: '自动取消：已超过领取时限。' } });
      throw new Error('该航班已超过计划出发后的领取窗口，签派已自动取消。');
    }
    if (current.userId && current.userId !== userId) throw new Error('该签派已被其他飞行员领取。');

    const dispatch = await this.prisma.dispatch.update({
      where: { id: current.id },
      data: { userId, status: 'BOOKED', bookedAt: new Date(), releasedAt: new Date() },
      include: this.dispatchInclude()
    });
    if (dispatch.scheduleId) await this.prisma.flightSchedule.update({ where: { id: dispatch.scheduleId }, data: { assignedUserId: userId, status: 'BOOKED' } }).catch(() => undefined);
    return dispatchToLegacy(dispatch);
  }

  async getDispatchPackage(dispatchId: string, userId?: string, isAdmin = false): Promise<unknown> {
    await this.expireOverdueDispatches();
    const dispatch = await this.findDispatchByAnyId(dispatchId);
    if (!dispatch) throw new Error('签派不存在。');
    this.assertDispatchAccess(dispatch, userId, isAdmin);
    return dispatchToLegacy(dispatch);
  }

  async refreshDispatchBriefing(dispatchId: string, userId?: string, isAdmin = false): Promise<unknown> {
    const dispatch = await this.findDispatchByAnyId(dispatchId);
    if (!dispatch) throw new Error('签派不存在。');
    this.assertDispatchAccess(dispatch, userId, isAdmin);
    // Stage 4.3 no longer regenerates local fuel/load/OFP estimates. Formal dispatch data must come from SimBrief import.
    return dispatchToLegacy(dispatch);
  }

  async importSimbriefToDispatch(dispatchId: string, input: SimbriefImportInput, userId?: string, isAdmin = false): Promise<unknown> {
    const dispatch = await this.findDispatchByAnyId(dispatchId);
    if (!dispatch) throw new Error('签派不存在。');
    this.assertDispatchOwnedOrAdmin(dispatch, userId, isAdmin);
    const result = await fetchLatestSimbrief(input);
    this.assertSimbriefMatchesDispatch(dispatch, result.summary);

    const briefing = await briefingFromSimbrief(result.summary, result.raw, {
      flightNumber: dispatch.flightNumber || dispatch.callsign,
      callsign: dispatch.callsign,
      dep: dispatch.dep,
      arr: dispatch.arr,
      aircraftType: dispatch.aircraftModel?.code || 'B738',
      routeText: dispatch.routeText,
      cruiseAltitude: dispatch.cruiseAltitude,
      plannedDepartureAt: dispatch.plannedDepartureAt,
      plannedArrivalAt: dispatch.plannedArrivalAt,
      passengerCount: dispatch.passengerCount,
      cargoKg: dispatch.cargoKg,
      costIndex: dispatch.costIndex,
      remarks: dispatch.remarks
    });

    // Keep the club schedule as the source of truth for flight number, aircraft, airports and planned times.
    briefing.flightNumber = dispatch.flightNumber || dispatch.callsign;
    briefing.dep = dispatch.dep;
    briefing.arr = dispatch.arr;
    briefing.aircraftType = dispatch.aircraftModel?.code || briefing.aircraftType;
    briefing.generation = {
      ...(briefing.generation || {}),
      mode: 'simbrief-imported',
      generatedAt: new Date().toISOString(),
      variabilityNote: 'SimBrief OFP passed SKY schedule validation. Club schedule times are retained when SimBrief time differs by <= 1 hour.'
    };
    briefing.ofp.limitations = [
      '已校验 SimBrief OFP 的起飞机场、到达机场、机型与本站排班一致。',
      '若 SimBrief 计划出发时间与排班相差不超过 1 小时，本站保留排班时刻，不采用 SimBrief 时刻覆盖。',
      'SimBrief 导入成功后，本次签派航路以 SimBrief OFP 为准，并覆盖排班中的公司航路显示。',
      ...(briefing.ofp.limitations || [])
    ];

    const route = await this.ensureRouteForPlan({ dep: dispatch.dep, arr: dispatch.arr, routeText: briefing.routeText, cruiseAltitude: briefing.cruiseAltitude, distanceNm: briefing.route.distanceNm });
    const updated = await this.prisma.dispatch.update({
      where: { id: dispatch.id },
      data: {
        flightNumber: dispatch.flightNumber || dispatch.callsign,
        callsign: dispatch.callsign,
        dep: dispatch.dep,
        arr: dispatch.arr,
        routeId: route.id,
        aircraftModelId: dispatch.aircraftModelId,
        routeText: briefing.routeText,
        cruiseAltitude: briefing.cruiseAltitude,
        source: 'simbrief',
        status: 'DISPATCHED',
        ...this.dispatchDataFromBriefing(briefing)
      },
      include: this.dispatchInclude()
    });
    await this.prisma.simbriefOfp.upsert({
      where: { dispatchId: dispatch.id },
      update: { userId: userId || dispatch.userId, externalId: String((result.raw as any)?.params?.request_id || (result.raw as any)?.general?.release || ''), callsign: dispatch.flightNumber || dispatch.callsign, summary: result.summary as any, rawJson: result.raw as any },
      create: { dispatchId: dispatch.id, userId: userId || dispatch.userId, externalId: String((result.raw as any)?.params?.request_id || (result.raw as any)?.general?.release || ''), callsign: dispatch.flightNumber || dispatch.callsign, summary: result.summary as any, rawJson: result.raw as any }
    });
    return dispatchToLegacy(updated);
  }

  async updateDispatchRoute(dispatchId: string, input: { routeText?: string }, userId?: string, isAdmin = false): Promise<unknown> {
    const dispatch = await this.findDispatchByAnyId(dispatchId);
    if (!dispatch) throw new Error('签派不存在。');
    this.assertDispatchOwnedOrAdmin(dispatch, userId, isAdmin);
    const routeText = String(input.routeText || '').trim().toUpperCase();
    if (!routeText) throw new Error('航路不能为空。');
    const route = await this.ensureRouteForPlan({ dep: dispatch.dep, arr: dispatch.arr, routeText, cruiseAltitude: dispatch.cruiseAltitude });
    const currentPlanning = dispatch.planningJson && typeof dispatch.planningJson === 'object' ? jsonSnapshot(dispatch.planningJson) : {};
    const tokens = routeText.split(/\s+/).filter(Boolean).slice(0, 180);
    const planningJson = {
      ...currentPlanning,
      routeText,
      route: {
        ...(currentPlanning.route || {}),
        tokens,
        fixes: tokens.filter((token: string) => !['DCT', 'SID', 'STAR', 'NIL', 'N/A', 'DIRECT', 'AUTO'].includes(token)).map((ident: string) => ({ ident })).slice(0, 160),
        source: 'pilot-edited'
      },
      ofp: {
        ...(currentPlanning.ofp || {}),
        limitations: [
          '航路由飞行员在本站手动更新；通常用于 MSFS 2024 Flight Planner / EFB 已更新航路后的记录。',
          ...((currentPlanning.ofp?.limitations || []) as string[])
        ]
      }
    };
    const updated = await this.prisma.dispatch.update({
      where: { id: dispatch.id },
      data: {
        routeId: route.id,
        routeText,
        routeJson: planningJson.route,
        planningJson,
        source: dispatch.source === 'simbrief' ? 'simbrief-route-edited' : dispatch.source
      },
      include: this.dispatchInclude()
    });
    return dispatchToLegacy(updated);
  }

  async markDispatchExecutionStarted(dispatchId: string, userId: string, meta: { startedAt?: string } = {}): Promise<unknown> {
    const dispatch = await this.findDispatchByAnyId(dispatchId);
    if (!dispatch) throw new Error('签派不存在。');
    this.assertDispatchOwnedOrAdmin(dispatch, userId, false);
    const status = upper(dispatch.status);
    if (['CANCELLED', 'EXPIRED', 'COMPLETED', 'APPROVED', 'REJECTED', 'SUBMITTED'].includes(status)) {
      throw new Error(`签派状态为 ${dispatch.status}，不能开始飞行。`);
    }
    const updated = await this.prisma.dispatch.update({
      where: { id: dispatch.id },
      data: {
        status: 'ENROUTE',
        dispatchedAt: meta.startedAt ? (asDate(meta.startedAt) || new Date()) : new Date(),
        releasedAt: dispatch.releasedAt || new Date()
      },
      include: this.dispatchInclude()
    });
    if (dispatch.scheduleId && dispatch.schedule?.plannedDepartureAt) {
      await this.prisma.flightSchedule.update({ where: { id: dispatch.scheduleId }, data: { status: 'DISPATCHED', assignedUserId: userId } }).catch(() => undefined);
    }
    return dispatchToLegacy(updated);
  }

  async markDispatchStartTimeout(dispatchId: string, userId: string, reason = '开始飞行超过计划起飞时间 2 小时，签派自动取消。'): Promise<unknown> {
    const dispatch = await this.findDispatchByAnyId(dispatchId);
    if (!dispatch) throw new Error('签派不存在。');
    this.assertDispatchOwnedOrAdmin(dispatch, userId, false);
    const isWeekly = dispatch.schedule ? this.isWeeklyTemplate(dispatch.schedule) : false;
    const updated = await this.prisma.$transaction(async (tx: any) => {
      const result = await tx.dispatch.update({
        where: { id: dispatch.id },
        data: {
          status: 'CANCELLED',
          cancelReason: reason,
          userId: null,
          releasedAt: null,
          dispatchedAt: null
        },
        include: this.dispatchInclude()
      });
      if (dispatch.scheduleId && !isWeekly) {
        await tx.flightSchedule.update({ where: { id: dispatch.scheduleId }, data: { status: 'EXPIRED', assignedUserId: null } }).catch(() => undefined);
      } else if (dispatch.scheduleId) {
        await tx.flightSchedule.update({ where: { id: dispatch.scheduleId }, data: { assignedUserId: null, status: 'PUBLISHED' } }).catch(() => undefined);
      }
      return result;
    });
    return dispatchToLegacy(updated);
  }

  async markDispatchMonitoringFinished(dispatchId: string, userId: string, input: MonitoringDispatchFinishInput = {}): Promise<unknown> {
    const dispatch = await this.findDispatchByAnyId(dispatchId);
    if (!dispatch) throw new Error('签派不存在。');
    this.assertDispatchOwnedOrAdmin(dispatch, userId, false);
    const evaluation = input.evaluation && typeof input.evaluation === 'object' ? jsonSnapshot(input.evaluation) : null;
    const finalStatus = input.accident || input.noCredit ? 'REJECTED' : (input.manualReview ? 'SUBMITTED' : 'COMPLETED');
    const currentPlanning = dispatch.planningJson && typeof dispatch.planningJson === 'object' ? jsonSnapshot(dispatch.planningJson) : {};
    const planningJson = {
      ...currentPlanning,
      monitoring: {
        ...(currentPlanning.monitoring || {}),
        finishedAt: new Date().toISOString(),
        finalStatus,
        actualArr: input.actualArr || evaluation?.actualArr || null,
        actualDep: input.actualDep || evaluation?.actualDep || null,
        accident: Boolean(input.accident),
        manualReview: Boolean(input.manualReview),
        noCredit: Boolean(input.noCredit),
        evaluation
      }
    };
    const isWeekly = dispatch.schedule ? this.isWeeklyTemplate(dispatch.schedule) : false;
    const updated = await this.prisma.$transaction(async (tx: any) => {
      const result = await tx.dispatch.update({
        where: { id: dispatch.id },
        data: {
          status: finalStatus,
          planningJson,
          cancelReason: input.accident || input.noCredit ? (evaluation?.accidentReasons?.[0]?.label || evaluation?.statusReason || '监控判定本次飞行无效。') : dispatch.cancelReason
        },
        include: this.dispatchInclude()
      });
      if (dispatch.scheduleId && !isWeekly) {
        await tx.flightSchedule.update({ where: { id: dispatch.scheduleId }, data: { status: 'COMPLETED', assignedUserId: null } }).catch(() => undefined);
        await tx.flightSchedule.delete({ where: { id: dispatch.scheduleId } }).catch(() => undefined);
      } else if (dispatch.scheduleId && isWeekly) {
        await tx.flightSchedule.update({ where: { id: dispatch.scheduleId }, data: { status: 'PUBLISHED', assignedUserId: null } }).catch(() => undefined);
      }
      return result;
    });
    return dispatchToLegacy(updated);
  }

  async cancelDispatchSelection(dispatchId: string, userId?: string, isAdmin = false): Promise<unknown> {
    const dispatch = await this.findDispatchByAnyId(dispatchId);
    if (!dispatch) throw new Error('签派不存在。');
    this.assertDispatchOwnedOrAdmin(dispatch, userId, isAdmin);
    const currentStatus = upper(dispatch.status);
    if (['ENROUTE', 'LANDED', 'SUBMITTED', 'APPROVED', 'COMPLETED', 'REJECTED'].includes(currentStatus)) {
      throw new Error('该签派已经开始飞行或已结束，不能取消领取。');
    }
    const activeSessions = await this.prisma.acarsSession.count({ where: { dispatchId: dispatch.id, status: 'ACTIVE' } }).catch(() => 0);
    if (activeSessions > 0) {
      throw new Error('监控程序已经开始记录飞行，不能再取消签派。');
    }
    const placeholder = this.simbriefRequiredBriefing({
      flightNumber: dispatch.flightNumber || dispatch.callsign,
      dep: dispatch.dep,
      arr: dispatch.arr,
      aircraftType: dispatch.aircraftModel?.code || 'B738',
      plannedDepartureAt: dispatch.plannedDepartureAt,
      plannedArrivalAt: dispatch.plannedArrivalAt,
      routeText: dispatch.schedule?.route?.routeText || dispatch.route?.routeText || 'DCT'
    });
    const updated = await this.prisma.$transaction(async (tx: any) => {
      await tx.simbriefOfp.deleteMany({ where: { dispatchId: dispatch.id } });
      const result = await tx.dispatch.update({
        where: { id: dispatch.id },
        data: {
          userId: null,
          status: 'PUBLISHED',
          bookedAt: null,
          releasedAt: null,
          dispatchedAt: null,
          source: 'schedule-pending-simbrief',
          routeText: dispatch.schedule?.route?.routeText || dispatch.route?.routeText || 'DCT',
          cruiseAltitude: '',
          releaseNumber: null,
          passengerCount: null,
          cargoKg: null,
          payloadKg: null,
          zfwKg: null,
          blockFuelKg: null,
          tripFuelKg: null,
          reserveFuelKg: null,
          alternateFuelKg: null,
          routeJson: placeholder.route,
          weatherJson: placeholder.weather,
          ofpJson: placeholder.ofp,
          planningJson: placeholder,
          ofpText: placeholder.ofp.text,
          cancelReason: '飞行员取消领取'
        },
        include: this.dispatchInclude()
      });
      if (dispatch.scheduleId && dispatch.schedule?.plannedDepartureAt) await tx.flightSchedule.update({ where: { id: dispatch.scheduleId }, data: { assignedUserId: null, status: 'PUBLISHED' } });
      return result;
    });
    return dispatchToLegacy(updated);
  }

  async adminDeleteDispatch(dispatchId: string, adminUserId: string): Promise<unknown> {
    const rawId = String(dispatchId || '').trim();
    const normalized = upper(rawId);
    const dispatch = await this.prisma.dispatch.findFirst({
      where: {
        OR: [
          { id: rawId },
          { legacyId: normalized },
          { callsign: normalized }
        ]
      },
      include: { aircraftModel: true, user: { include: this.userInclude() } }
    });
    if (!dispatch) throw new Error('签派不存在或已被删除。');
    const snapshot = jsonSnapshot(dispatchToLegacy(dispatch));
    await this.prisma.$transaction(async (tx: any) => {
      await tx.dispatch.delete({ where: { id: dispatch.id } });
      await tx.adminAuditLog.create({
        data: { adminUserId, action: 'dispatch.delete', targetType: 'dispatch', targetId: dispatch.id, beforeJson: snapshot }
      });
    });
    return { deleted: true, dispatch: snapshot };
  }

  async recordManualDispatch(dispatch: DispatchRecord): Promise<void> {
    await this.createDispatch(dispatch);
  }

  async recordTelemetry(point: TelemetryPoint): Promise<void> {
    const aircraftModelCode = upper(point.aircraftType);
    let aircraftModelId: string | undefined;
    if (aircraftModelCode && aircraftModelCode !== 'UNK') {
      const aircraftModel = await this.prisma.aircraftModel.upsert({
        where: { code: aircraftModelCode },
        update: {},
        create: { code: aircraftModelCode, name: aircraftModelCode, category: 'airliner', icaoType: aircraftModelCode, allowed: true }
      });
      aircraftModelId = aircraftModel.id;
    }

    const receivedAt = asDate(point.receivedAt) || new Date();
    const session = await this.prisma.acarsSession.upsert({
      where: { sessionId: point.sessionId },
      update: {
        callsign: point.callsign,
        dep: point.dep || undefined,
        arr: point.arr || undefined,
        source: point.source,
        status: 'ACTIVE',
        lastSeenAt: receivedAt,
        aircraftModelId
      },
      create: {
        sessionId: point.sessionId,
        callsign: point.callsign,
        dep: point.dep || undefined,
        arr: point.arr || undefined,
        source: point.source,
        firstSeenAt: receivedAt,
        lastSeenAt: receivedAt,
        aircraftModelId
      }
    });

    await this.prisma.telemetryPoint.create({
      data: {
        acarsSessionId: session.id,
        sessionId: point.sessionId,
        callsign: point.callsign,
        lat: point.lat,
        lon: point.lon,
        altitudeFt: point.altitudeFt,
        groundSpeedKt: point.groundSpeedKt,
        verticalSpeedFpm: point.verticalSpeedFpm,
        headingDeg: point.headingDeg,
        onGround: point.onGround,
        phase: point.phase,
        fuelKg: point.fuelKg,
        zfwKg: point.zfwKg,
        simTime: asDate(point.simTime),
        receivedAt
      }
    });
  }

  async markAcarsSessionEnded(sessionId: string, status: 'ENDED' | 'CANCELLED'): Promise<void> {
    await this.prisma.acarsSession.updateMany({
      where: { sessionId },
      data: { status, endedAt: new Date(), lastSeenAt: new Date() }
    });
  }

  async disconnect(): Promise<void> {
    await this.prisma.$disconnect();
  }
}

export async function createCoreDataService(config: AppConfig): Promise<CoreDataService> {
  if (!config.enablePrisma) {
    return new DisabledCoreDataService('Prisma database disabled by ENABLE_PRISMA=false.', config);
  }

  if (!config.databaseUrl) {
    return new DisabledCoreDataService('DATABASE_URL is not configured. Stage 0 JSON fallback is still available.', config);
  }

  try {
    const prismaModule = await import('@prisma/client');
    const PrismaClient = (prismaModule as any).PrismaClient;
    const prisma = new PrismaClient();
    await prisma.$connect();
    return new PrismaCoreDataService(prisma, config);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to initialize Prisma database.';
    console.warn('Stage 2+3 database unavailable, continuing with Stage 0 JSON fallback:', message);
    return new DisabledCoreDataService(message, config);
  }
}
