import type { Express, Request, Response } from 'express';
import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';

type QqStateRecord = {
  returnTo: string;
  createdAt: number;
};

const qqReviewStateStore = new Map<string, QqStateRecord>();
const prisma = new PrismaClient();

function clean(value: unknown): string | undefined {
  const text = String(value ?? '').trim();
  return text || undefined;
}

function publicToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function addDays(days: number): Date {
  const date = new Date();
  date.setDate(date.getDate() + Number(days || 7));
  return date;
}

function webRedirect(config: any, targetHash = 'home', params: Record<string, string> = {}): string {
  const url = new URL(config.webOrigin || 'http://localhost:5173');
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  url.hash = targetHash;
  return url.toString();
}

function authSuccessRedirect(config: any, token: string, targetHash = 'home'): string {
  return webRedirect(config, targetHash, { auth_token: token });
}

function requestMeta(req: Request): { userAgent?: string; ip?: string } {
  return {
    userAgent: clean(req.header('user-agent')),
    ip: clean(req.ip || req.socket.remoteAddress)
  };
}

function parseQqJsonp(text: string): any {
  const trimmed = text.trim();
  const match = trimmed.match(/^[a-zA-Z_][a-zA-Z0-9_]*\((.*)\);?$/s);
  return JSON.parse(match ? match[1] : trimmed);
}

async function createUserSession(userId: string, config: any, req: Request): Promise<string> {
  const token = publicToken();
  const meta = requestMeta(req);
  await prisma.userSession.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      scope: 'USER',
      userAgent: meta.userAgent,
      ip: meta.ip,
      expiresAt: addDays(Number(config.sessionTtlDays || 7))
    }
  });
  return token;
}

async function fetchQqAccessToken(config: any, code: string): Promise<string> {
  const params = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: String(config.qqConnectAppId || ''),
    client_secret: String(config.qqConnectAppKey || ''),
    code,
    redirect_uri: String(config.qqConnectRedirectUri || ''),
    fmt: 'json'
  });

  const response = await fetch(`https://graph.qq.com/oauth2.0/token?${params.toString()}`);
  const text = await response.text();
  if (!response.ok) throw new Error(`QQ access_token request failed: ${text}`);

  try {
    const json = JSON.parse(text);
    if (json.access_token) return String(json.access_token);
    throw new Error(json.error_description || json.error || text);
  } catch {
    const parsed = new URLSearchParams(text);
    const token = parsed.get('access_token');
    if (!token) throw new Error(`Cannot parse QQ access_token response: ${text}`);
    return token;
  }
}

async function fetchQqOpenId(accessToken: string): Promise<string> {
  const response = await fetch(`https://graph.qq.com/oauth2.0/me?access_token=${encodeURIComponent(accessToken)}`);
  const text = await response.text();
  if (!response.ok) throw new Error(`QQ openid request failed: ${text}`);
  const data = parseQqJsonp(text);
  if (!data.openid) throw new Error(`QQ openid response does not include openid: ${text}`);
  return String(data.openid);
}

async function fetchQqUserInfo(config: any, accessToken: string, openId: string): Promise<any> {
  const params = new URLSearchParams({
    access_token: accessToken,
    oauth_consumer_key: String(config.qqConnectAppId || ''),
    openid: openId
  });

  const response = await fetch(`https://graph.qq.com/user/get_user_info?${params.toString()}`);
  const data = await response.json() as any;
  if (!response.ok || Number(data.ret || 0) !== 0) {
    throw new Error(`QQ get_user_info request failed: ${JSON.stringify(data)}`);
  }
  return data;
}

async function ensurePendingApplication(userId: string, input: {
  displayName?: string;
  qqNumber?: string;
  applicantNote?: string;
}): Promise<void> {
  const existingPending = await prisma.membershipApplication.findFirst({
    where: { userId, status: 'PENDING' }
  });

  if (existingPending) return;

  await prisma.membershipApplication.create({
    data: {
      userId,
      displayName: input.displayName,
      qqNumber: input.qqNumber,
      applicantNote: input.applicantNote || 'QQ 登录后自动创建的入社审核申请。',
      status: 'PENDING'
    }
  });
}

async function upsertQqUser(openId: string, profile: {
  nickname?: string;
  avatarUrl?: string;
  raw?: any;
  qqNumber?: string;
}): Promise<any> {
  const nickname = clean(profile.nickname) || `QQ 用户 ${openId.slice(0, 6)}`;
  const avatarUrl = clean(profile.avatarUrl);

  const existingAccount = await prisma.userAuthAccount.findUnique({
    where: { provider_providerUserId: { provider: 'QQ', providerUserId: openId } },
    include: { user: { include: { profile: true, stats: true, ranks: true, typeRatings: { include: { aircraftModel: true } }, adminRoles: { include: { role: true } }, membershipApplications: { orderBy: { createdAt: 'desc' }, take: 1, include: { invitationCode: true } } } } }
  });

  if (existingAccount) {
    const updated = await prisma.user.update({
      where: { id: existingAccount.userId },
      data: {
        profile: {
          upsert: {
            update: {
              avatarUrl,
              qqNumber: clean(profile.qqNumber) || existingAccount.user.profile?.qqNumber || undefined
            },
            create: {
              displayName: nickname,
              avatarUrl,
              qqNumber: clean(profile.qqNumber)
            }
          }
        },
        stats: { upsert: { update: {}, create: {} } },
        authAccounts: {
          update: {
            where: { id: existingAccount.id },
            data: {
              username: nickname,
              metadata: {
                nickname,
                avatarUrl,
                raw: profile.raw || {}
              }
            }
          }
        }
      },
      include: { profile: true, stats: true, ranks: true, typeRatings: { include: { aircraftModel: true } }, adminRoles: { include: { role: true } }, membershipApplications: { orderBy: { createdAt: 'desc' }, take: 1, include: { invitationCode: true } } }
    });

    if (updated.status === 'PENDING') {
      await ensurePendingApplication(updated.id, { displayName: nickname, qqNumber: profile.qqNumber });
    }

    return updated;
  }

  const created = await prisma.user.create({
    data: {
      status: 'PENDING',
      profile: {
        create: {
          displayName: nickname,
          avatarUrl,
          qqNumber: clean(profile.qqNumber),
          department: '模拟飞行社区'
        }
      },
      stats: { create: {} },
      authAccounts: {
        create: {
          provider: 'QQ',
          providerUserId: openId,
          username: nickname,
          metadata: {
            nickname,
            avatarUrl,
            raw: profile.raw || {}
          }
        }
      }
    },
    include: { profile: true, stats: true, ranks: true, typeRatings: { include: { aircraftModel: true } }, adminRoles: { include: { role: true } }, membershipApplications: { orderBy: { createdAt: 'desc' }, take: 1, include: { invitationCode: true } } }
  });

  await ensurePendingApplication(created.id, { displayName: nickname, qqNumber: profile.qqNumber });
  return created;
}

function jsonError(res: Response, status: number, message: string): void {
  res.status(status).json({ ok: false, error: message });
}

/**
 * Mounts QQ Connect routes in "QQ login + admin review" mode.
 *
 * Place this before the legacy /api/v1/auth/config and /api/v1/auth/qq/login
 * handlers so these official-review handlers take priority.
 */
export function mountOfficialQqReviewAuth(app: Express, config: any): void {
  app.get('/api/v1/auth/config', (_req, res) => {
    res.json({
      qqConfigured: Boolean(config.qqConnectAppId && config.qqConnectAppKey && config.qqConnectRedirectUri),
      devQqLoginEnabled: Boolean(config.devQqLoginEnabled),
      qqReviewMode: true,
      redirectUri: config.qqConnectRedirectUri
    });
  });

  app.get('/api/v1/auth/qq/login', (req, res) => {
    if (!config.qqConnectAppId || !config.qqConnectAppKey || !config.qqConnectRedirectUri) {
      res.status(503).send('QQ 登录尚未配置。请在 server/.env 填写 QQ_CONNECT_APP_ID、QQ_CONNECT_APP_KEY 和 QQ_CONNECT_REDIRECT_URI。');
      return;
    }

    const state = crypto.randomBytes(24).toString('base64url');
    const returnTo = typeof req.query.returnTo === 'string' ? req.query.returnTo : 'home';
    qqReviewStateStore.set(state, { returnTo, createdAt: Date.now() });

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: String(config.qqConnectAppId),
      redirect_uri: String(config.qqConnectRedirectUri),
      state
    });

    res.redirect(`https://graph.qq.com/oauth2.0/authorize?${params.toString()}`);
  });

  app.get('/api/v1/auth/qq/callback', async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const stateRecord = qqReviewStateStore.get(state);
    qqReviewStateStore.delete(state);

    if (!code || !stateRecord || Date.now() - stateRecord.createdAt > 10 * 60 * 1000) {
      res.redirect(webRedirect(config, 'login', { auth_error: 'QQ 登录状态已失效，请重试。' }));
      return;
    }

    try {
      const accessToken = await fetchQqAccessToken(config, code);
      const openId = await fetchQqOpenId(accessToken);
      const userInfo = await fetchQqUserInfo(config, accessToken, openId);

      const user = await upsertQqUser(openId, {
        nickname: userInfo.nickname,
        avatarUrl: userInfo.figureurl_qq_2 || userInfo.figureurl_qq_1 || userInfo.figureurl_2 || userInfo.figureurl_1,
        raw: userInfo
      });

      const token = await createUserSession(user.id, config, req);
      res.redirect(authSuccessRedirect(config, token, stateRecord.returnTo || (user.status === 'ACTIVE' ? 'home' : 'profile')));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'QQ 登录失败。';
      res.redirect(webRedirect(config, 'login', { auth_error: message }));
    }
  });

  app.post('/api/v1/auth/qq/dev-login', async (req, res) => {
    if (!config.devQqLoginEnabled) {
      jsonError(res, 403, 'DEV_QQ_LOGIN_ENABLED=false，当前禁止本地模拟 QQ 登录。');
      return;
    }

    try {
      const openId = clean(req.body.openId || req.body.qqOpenId);
      if (!openId) {
        jsonError(res, 400, '本地测试登录需要填写 OpenID。');
        return;
      }

      const user = await upsertQqUser(openId, {
        nickname: clean(req.body.nickname || req.body.qqNickname) || '本地 QQ 测试用户',
        avatarUrl: clean(req.body.avatarUrl),
        qqNumber: clean(req.body.qqNumber),
        raw: { dev: true }
      });

      const token = await createUserSession(user.id, config, req);
      res.json({ ok: true, token, user, registered: user.status === 'ACTIVE', reviewRequired: user.status !== 'ACTIVE' });
    } catch (error) {
      jsonError(res, 500, error instanceof Error ? error.message : '本地模拟 QQ 登录失败。');
    }
  });

  app.post('/api/v1/auth/qq/dev-register', async (req, res) => {
    if (!config.devQqLoginEnabled) {
      jsonError(res, 403, 'DEV_QQ_LOGIN_ENABLED=false，当前禁止本地模拟 QQ 注册。');
      return;
    }

    try {
      const openId = clean(req.body.openId || req.body.qqOpenId);
      if (!openId) {
        jsonError(res, 400, '本地测试注册需要填写 OpenID。');
        return;
      }

      const user = await upsertQqUser(openId, {
        nickname: clean(req.body.nickname || req.body.qqNickname || req.body.displayName) || '本地 QQ 测试用户',
        avatarUrl: clean(req.body.avatarUrl),
        qqNumber: clean(req.body.qqNumber),
        raw: { dev: true, applicationForm: req.body || {} }
      });

      await ensurePendingApplication(user.id, {
        displayName: clean(req.body.displayName || req.body.nickname),
        qqNumber: clean(req.body.qqNumber),
        applicantNote: clean(req.body.applicantNote) || '本地模拟 QQ 注册提交的入社审核申请。'
      });

      const token = await createUserSession(user.id, config, req);
      res.status(201).json({ ok: true, token, user, registered: user.status === 'ACTIVE', reviewRequired: user.status !== 'ACTIVE' });
    } catch (error) {
      jsonError(res, 500, error instanceof Error ? error.message : '本地模拟 QQ 注册失败。');
    }
  });
}
