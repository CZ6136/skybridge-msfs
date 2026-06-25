import type { Express, Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function tokenFromRequest(req: Request): string | null {
  const auth = req.header('authorization') || '';
  const bearer = auth.match(/^Bearer\s+(.+)$/i);
  if (bearer?.[1]) return bearer[1].trim();

  const sessionToken = req.header('x-session-token');
  if (sessionToken) return sessionToken.trim();

  const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  return queryToken || null;
}

function isWhitelisted(path: string): boolean {
  // 这些接口不暴露平台业务信息：
  // - health 用于本地检查
  // - auth 用于 QQ 登录、回调、待审核状态查询、退出登录
  // - 静态/根路径不属于 /api/v1 业务数据
  if (!path.startsWith('/api/v1/')) return true;
  if (path === '/api/v1/health') return true;
  if (path === '/api/v1/auth' || path.startsWith('/api/v1/auth/')) return true;
  return false;
}

function blocked(res: Response): void {
  res.status(403).json({
    ok: false,
    code: 'ACCOUNT_PENDING_REVIEW',
    reviewRequired: true,
    error: '账号正在等待管理员审核，审核通过前不能进入平台或查看任何运行数据。'
  });
}

async function getSessionUser(req: Request) {
  const token = tokenFromRequest(req);
  if (!token) return null;

  const tokenHash = sha256(token);
  const now = new Date();

  return prisma.userSession.findFirst({
    where: {
      tokenHash,
      expiresAt: { gt: now }
    },
    include: {
      user: {
        select: {
          id: true,
          status: true,
          profile: {
            select: {
              displayName: true,
              avatarUrl: true
            }
          },
          adminRoles: {
            include: {
              role: true
            }
          }
        }
      }
    }
  });
}

/**
 * Strict pending-review gate.
 *
 * 目标：
 * 1. QQ 登录可以完成，用于生成待审核账号。
 * 2. 管理员审核前，PENDING / SUSPENDED 等非 ACTIVE 用户不能访问任何平台业务 API。
 * 3. 管理员和已审核用户不受影响。
 * 4. 审核状态查询只返回极少量信息，方便前端显示“等待审核”页面。
 */
export function mountStrictPendingReviewGate(app: Express): void {
  app.get('/api/v1/auth/review-status', async (req: Request, res: Response) => {
    try {
      const session = await getSessionUser(req);
      if (!session?.user) {
        res.status(401).json({
          ok: false,
          authenticated: false,
          reviewRequired: false,
          error: '未登录。'
        });
        return;
      }

      const isAdmin = session.scope === 'ADMIN' || session.user.adminRoles.length > 0;
      const active = session.user.status === 'ACTIVE' || isAdmin;

      res.json({
        ok: true,
        authenticated: true,
        active,
        reviewRequired: !active,
        status: session.user.status,
        displayName: session.user.profile?.displayName || null,
        avatarUrl: session.user.profile?.avatarUrl || null
      });
    } catch (error) {
      res.status(500).json({
        ok: false,
        error: error instanceof Error ? error.message : '无法读取审核状态。'
      });
    }
  });

  app.use(async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (isWhitelisted(req.path)) {
        next();
        return;
      }

      const session = await getSessionUser(req);

      // 没有 token 的请求交给原有 requireUser/requireAdmin 处理，避免改变原 401 行为。
      if (!session?.user) {
        next();
        return;
      }

      const isAdmin = session.scope === 'ADMIN' || session.user.adminRoles.length > 0;
      if (isAdmin) {
        next();
        return;
      }

      if (session.user.status !== 'ACTIVE') {
        blocked(res);
        return;
      }

      next();
    } catch (error) {
      res.status(500).json({
        ok: false,
        error: error instanceof Error ? error.message : '审核拦截器发生错误。'
      });
    }
  });
}
