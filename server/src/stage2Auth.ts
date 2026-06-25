// Stage 2 legacy compatibility shim.
//
// Earlier local overlay packages created this file and TypeScript will still compile every
// `server/src/*.ts` file even if the Stage 2+3 router no longer imports it. Keeping this
// lightweight shim prevents stale local files from breaking `npm run build` after overlaying
// the normalized Stage 2+3 project.
import type { AppConfig } from './config.js';

export interface Stage2AuthStatus {
  enabled: boolean;
  connected: boolean;
  devQqLogin: boolean;
  autoApproveInvited: boolean;
  sessionTtlDays: number;
  counts: {
    invitationCodes: number;
    pendingApplications: number;
    approvedApplications: number;
    activeSessions: number;
  };
  error?: string;
}

export interface Stage2LoginInput {
  qqOpenId?: string;
  qqNickname?: string;
  avatarUrl?: string;
  invitationCode?: string;
  displayName?: string;
  callsign?: string;
  email?: string;
  studentId?: string;
  qqNumber?: string;
  department?: string;
}

export interface Stage2RequestMeta { ip?: string; userAgent?: string }
export interface Stage2SessionUser { id: string; [key: string]: unknown }
export interface Stage2LoginResult { ok: true; token: string; user: Stage2SessionUser; applicationStatus: string; message: string }
export interface CreateInvitationInput { code?: string; label?: string; maxUses?: number; expiresAt?: string; active?: boolean }
export interface ReviewApplicationInput { reviewerNote?: string }

export interface Stage2AuthService {
  status(): Promise<Stage2AuthStatus>;
  loginWithQqAndInvitation(input: Stage2LoginInput, meta?: Stage2RequestMeta): Promise<Stage2LoginResult>;
  getSessionUser(token: string): Promise<Stage2SessionUser | null>;
  logout(token: string): Promise<void>;
  listInvitationCodes(): Promise<unknown[]>;
  createInvitationCode(input: CreateInvitationInput): Promise<unknown>;
  listMembershipApplications(): Promise<unknown[]>;
  approveMembershipApplication(id: string, input?: ReviewApplicationInput, meta?: Stage2RequestMeta): Promise<unknown>;
  rejectMembershipApplication(id: string, input?: ReviewApplicationInput, meta?: Stage2RequestMeta): Promise<unknown>;
  disconnect(): Promise<void>;
}

class LegacyStage2Shim implements Stage2AuthService {
  constructor(private readonly config: AppConfig) {}

  async status(): Promise<Stage2AuthStatus> {
    return {
      enabled: this.config.enablePrisma,
      connected: false,
      devQqLogin: this.config.devQqLoginEnabled,
      autoApproveInvited: false,
      sessionTtlDays: this.config.sessionTtlDays,
      counts: { invitationCodes: 0, pendingApplications: 0, approvedApplications: 0, activeSessions: 0 },
      error: 'Stage 2 legacy service has been replaced by the Stage 2+3 normalized auth flow in coreData.ts.'
    };
  }

  async loginWithQqAndInvitation(): Promise<Stage2LoginResult> {
    throw new Error('旧版 Stage 2 入口已停用，请使用 /api/v1/auth/qq/dev-login 与 /api/v1/membership/applications。');
  }

  async getSessionUser(): Promise<Stage2SessionUser | null> { return null; }
  async logout(): Promise<void> {}
  async listInvitationCodes(): Promise<unknown[]> { return []; }
  async createInvitationCode(): Promise<unknown> { throw new Error('旧版 Stage 2 入口已停用。'); }
  async listMembershipApplications(): Promise<unknown[]> { return []; }
  async approveMembershipApplication(): Promise<unknown> { throw new Error('旧版 Stage 2 入口已停用。'); }
  async rejectMembershipApplication(): Promise<unknown> { throw new Error('旧版 Stage 2 入口已停用。'); }
  async disconnect(): Promise<void> {}
}

export async function createStage2AuthService(config: AppConfig): Promise<Stage2AuthService> {
  return new LegacyStage2Shim(config);
}
