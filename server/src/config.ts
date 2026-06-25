import 'dotenv/config';
import path from 'node:path';

export interface AppConfig {
  port: number;
  acarsApiKey: string;
  corsOrigin: string;
  inactiveFlightTtlSeconds: number;
  dataFile: string;
  databaseUrl: string;
  enablePrisma: boolean;
  webOrigin: string;
  sessionTtlDays: number;
  qqConnectAppId: string;
  qqConnectAppKey: string;
  qqConnectRedirectUri: string;
  devQqLoginEnabled: boolean;
  // Legacy Stage 2 overlay compatibility aliases.
  stage2AdminKey: string;
  stage2DevQqLogin: boolean;
  stage2AutoApproveInvited: boolean;
  stage2SessionTtlDays: number;
}

function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function boolFromEnv(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  return !['0', 'false', 'no', 'off'].includes(raw.trim().toLowerCase());
}

function stringFromEnv(name: string, fallback: string): string {
  const raw = process.env[name];
  return raw === undefined || raw.trim() === '' ? fallback : raw.trim();
}

export function loadConfig(): AppConfig {
  const dataFileFromEnv = process.env.DATA_FILE || 'data/skybridge-db.json';
  const port = intFromEnv('PORT', 8787);

  return {
    port,
    acarsApiKey: process.env.ACARS_API_KEY || 'dev-secret-change-me',
    corsOrigin: process.env.CORS_ORIGIN || '*',
    inactiveFlightTtlSeconds: intFromEnv('INACTIVE_FLIGHT_TTL_SECONDS', 180),
    dataFile: path.resolve(process.cwd(), dataFileFromEnv),
    databaseUrl: process.env.DATABASE_URL || '',
    enablePrisma: boolFromEnv('ENABLE_PRISMA', true),
    webOrigin: stringFromEnv('WEB_ORIGIN', 'http://localhost:5173'),
    sessionTtlDays: intFromEnv('SESSION_TTL_DAYS', 14),
    qqConnectAppId: stringFromEnv('QQ_CONNECT_APP_ID', ''),
    qqConnectAppKey: stringFromEnv('QQ_CONNECT_APP_KEY', ''),
    qqConnectRedirectUri: stringFromEnv('QQ_CONNECT_REDIRECT_URI', `http://localhost:${port}/api/v1/auth/qq/callback`),
    devQqLoginEnabled: boolFromEnv('DEV_QQ_LOGIN_ENABLED', boolFromEnv('STAGE2_DEV_QQ_LOGIN', false)),
    stage2AdminKey: stringFromEnv('STAGE2_ADMIN_KEY', 'local-admin-change-me'),
    stage2DevQqLogin: boolFromEnv('STAGE2_DEV_QQ_LOGIN', boolFromEnv('DEV_QQ_LOGIN_ENABLED', false)),
    stage2AutoApproveInvited: boolFromEnv('STAGE2_AUTO_APPROVE_INVITED', false),
    stage2SessionTtlDays: intFromEnv('STAGE2_SESSION_TTL_DAYS', intFromEnv('SESSION_TTL_DAYS', 14))
  };
}

export function redactDatabaseUrl(databaseUrl: string): string {
  if (!databaseUrl) return '';
  try {
    const url = new URL(databaseUrl);
    if (url.password) url.password = '***';
    if (url.username) url.username = `${url.username}`;
    return url.toString();
  } catch {
    return databaseUrl.replace(/:\/\/([^:]+):([^@]+)@/, '://$1:***@');
  }
}
