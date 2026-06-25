import 'dotenv/config';
import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

function hashPassword(password: string, salt = crypto.randomBytes(16).toString('hex'), iterations = 120_000) {
  const passwordHash = crypto.pbkdf2Sync(password, salt, iterations, 32, 'sha256').toString('hex');
  return { passwordHash, salt, iterations };
}

function env(name: string, fallback: string): string {
  const raw = process.env[name];
  return raw === undefined || raw.trim() === '' ? fallback : raw.trim();
}

async function findSeedUserByCallsignOrEmail(callsign: string, email: string) {
  const byCallsign = callsign
    ? await prisma.user.findUnique({ where: { callsign }, include: { profile: true } })
    : null;
  if (byCallsign) return byCallsign;

  const byEmail = email
    ? await prisma.user.findUnique({ where: { email }, include: { profile: true } })
    : null;
  return byEmail;
}

async function upsertSeedUser(input: {
  callsign: string;
  email: string;
  status: 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  displayName: string;
  qqNumber?: string;
  department?: string;
  bio?: string;
  initialScore?: number;
}) {
  const callsign = input.callsign.toUpperCase();
  const email = input.email;
  const existing = await findSeedUserByCallsignOrEmail(callsign, email);

  if (existing) {
    const emailOwner = email ? await prisma.user.findUnique({ where: { email } }) : null;
    const callsignOwner = callsign ? await prisma.user.findUnique({ where: { callsign } }) : null;

    const safeEmail = !emailOwner || emailOwner.id === existing.id ? email : existing.email;
    const safeCallsign = !callsignOwner || callsignOwner.id === existing.id ? callsign : existing.callsign;

    const user = await prisma.user.update({
      where: { id: existing.id },
      data: {
        status: input.status,
        email: safeEmail,
        callsign: safeCallsign
      },
      include: { profile: true }
    });

    await prisma.userProfile.upsert({
      where: { userId: user.id },
      update: {
        displayName: input.displayName,
        qqNumber: input.qqNumber || undefined,
        department: input.department,
        bio: input.bio
      },
      create: {
        userId: user.id,
        displayName: input.displayName,
        qqNumber: input.qqNumber || undefined,
        department: input.department,
        bio: input.bio
      }
    });

    await prisma.userStats.upsert({
      where: { userId: user.id },
      update: {},
      create: { userId: user.id, score: input.initialScore ?? 0 }
    });

    return prisma.user.findUniqueOrThrow({ where: { id: user.id }, include: { profile: true } });
  }

  return prisma.user.create({
    data: {
      callsign,
      email,
      status: input.status,
      profile: {
        create: {
          displayName: input.displayName,
          qqNumber: input.qqNumber || undefined,
          department: input.department,
          bio: input.bio
        }
      },
      stats: { create: { score: input.initialScore ?? 0 } }
    },
    include: { profile: true }
  });
}

async function main() {
  const superAdminRole = await prisma.adminRole.upsert({
    where: { code: 'super-admin' },
    update: {
      name: '超级管理员',
      description: '社区负责人，拥有 Stage 2+3 本地测试最高权限',
      permissions: {
        users: ['read', 'write', 'approve', 'rank'],
        admission: ['read', 'write', 'approve', 'reject'],
        dispatches: ['read', 'write'],
        fleet: ['read', 'write'],
        acars: ['read', 'cancel'],
        scoring: ['read', 'write'],
        system: ['read', 'write']
      }
    },
    create: {
      code: 'super-admin',
      name: '超级管理员',
      description: '社区负责人，拥有 Stage 2+3 本地测试最高权限',
      permissions: {
        users: ['read', 'write', 'approve', 'rank'],
        admission: ['read', 'write', 'approve', 'reject'],
        dispatches: ['read', 'write'],
        fleet: ['read', 'write'],
        acars: ['read', 'cancel'],
        scoring: ['read', 'write'],
        system: ['read', 'write']
      }
    }
  });

  const adminRole = await prisma.adminRole.upsert({
    where: { code: 'club-admin' },
    update: {},
    create: {
      code: 'club-admin',
      name: '社区管理员',
      description: '运行、签派、机队和成员管理权限组',
      permissions: {
        users: ['read', 'write'],
        admission: ['read', 'approve'],
        dispatches: ['read', 'write'],
        fleet: ['read', 'write'],
        acars: ['read', 'cancel'],
        scoring: ['read']
      }
    }
  });

  const adminUsername = env('STAGE3_ADMIN_USERNAME', 'admin');
  const adminPassword = env('STAGE3_ADMIN_PASSWORD', 'ChangeMe-Skybridge-2026!');
  const adminCallsign = env('STAGE3_ADMIN_CALLSIGN', 'SKY000').toUpperCase();
  const adminEmail = env('STAGE3_ADMIN_EMAIL', 'admin@example.local');
  const adminDisplayName = env('STAGE3_ADMIN_DISPLAY_NAME', '模拟飞行社区负责人');
  const adminQqOpenId = env('STAGE3_ADMIN_QQ_OPENID', '');
  const adminQqNumber = env('STAGE3_ADMIN_QQ_NUMBER', '');

  const adminUser = await upsertSeedUser({
    callsign: adminCallsign,
    email: adminEmail,
    status: 'ACTIVE',
    displayName: adminDisplayName,
    qqNumber: adminQqNumber || undefined,
    department: '模拟飞行社区',
    bio: 'Stage 2+3 种子超级管理员。',
    initialScore: 0
  });

  await prisma.userAdminRole.upsert({
    where: { userId_roleId: { userId: adminUser.id, roleId: superAdminRole.id } },
    update: {},
    create: { userId: adminUser.id, roleId: superAdminRole.id }
  });

  const passwordMetadata = hashPassword(adminPassword);
  await prisma.userAuthAccount.upsert({
    where: { provider_providerUserId: { provider: 'ADMIN', providerUserId: adminUsername } },
    update: { username: adminUsername, metadata: passwordMetadata },
    create: { userId: adminUser.id, provider: 'ADMIN', providerUserId: adminUsername, username: adminUsername, metadata: passwordMetadata }
  });

  if (adminQqOpenId) {
    await prisma.userAuthAccount.upsert({
      where: { provider_providerUserId: { provider: 'QQ', providerUserId: adminQqOpenId } },
      update: { userId: adminUser.id, username: adminDisplayName, metadata: { seededAdmin: true } },
      create: { userId: adminUser.id, provider: 'QQ', providerUserId: adminQqOpenId, username: adminDisplayName, metadata: { seededAdmin: true } }
    });
  }

  const b738MsfsRules = {
    msfsAtcModel: 'B738',
    msfsAliases: ['B738', '737800', '737-800', 'PMDG 737-800'],
    msfsTitlePatterns: ['Boeing 737-800', '737-800', 'PMDG 737']
  };
  const b77wMsfsRules = {
    msfsAtcModel: 'B77W',
    msfsAliases: ['B77W', '777300ER', '777-300ER'],
    msfsTitlePatterns: ['Boeing 777-300ER', '777-300ER']
  };

  const b738 = await prisma.aircraftModel.upsert({
    where: { code: 'B738' },
    update: b738MsfsRules,
    create: {
      code: 'B738',
      manufacturer: 'Boeing',
      name: 'Boeing 737-800',
      category: 'airliner',
      icaoType: 'B738',
      engineCount: 2,
      allowed: true,
      ...b738MsfsRules
    }
  });

  const b77w = await prisma.aircraftModel.upsert({
    where: { code: 'B77W' },
    update: b77wMsfsRules,
    create: {
      code: 'B77W',
      manufacturer: 'Boeing',
      name: 'Boeing 777-300ER',
      category: 'airliner',
      icaoType: 'B77W',
      engineCount: 2,
      allowed: true,
      ...b77wMsfsRules
    }
  });



  const livery = await prisma.livery.upsert({
    where: { code: 'SKY-DEFAULT' },
    update: {},
    create: {
      code: 'SKY-DEFAULT',
      name: 'Skybridge MSFS 默认涂装',
      aircraftModelId: b738.id,
      allowed: true
    }
  });

  // 不再强制写入示例机队飞机。旧版本地测试中曾写入 B-SKY01/SKY01 与 B-SKY77/SKY77，
  // 这些不是社区真实存在的飞机；保留本清理逻辑，方便你需要时运行一次 db:seed 移除旧测试数据。
  await prisma.fleetAircraft.deleteMany({
    where: {
      OR: [
        { registration: { in: ['B-SKY01', 'B-SKY77'] } },
        { tailNumber: { in: ['SKY01', 'SKY77'] } }
      ]
    }
  });

  // 清理旧版 seed 曾创建的测试飞行员、测试排班和测试签派；不再自动写入这些内容。
  await prisma.dispatch.deleteMany({
    where: { OR: [{ legacyId: 'SKY101' }, { callsign: 'SKY101' }, { flightNumber: 'SKY101' }] }
  });
  await prisma.flightSchedule.deleteMany({
    where: { OR: [{ id: 'stage1-schedule-zsnj-zspd-sky001' }, { flightNumber: 'SKY001' }] }
  });
  const legacyTestUsers = await prisma.user.findMany({
    where: { OR: [{ callsign: 'SKY001' }, { email: 'sky001@example.local' }] },
    select: { id: true }
  });
  for (const legacyUser of legacyTestUsers) {
    await prisma.user.delete({ where: { id: legacyUser.id } });
  }

  await prisma.invitationCode.upsert({
    where: { code: 'SKY-STAGE3' },
    update: { disabled: false, maxUses: 100, description: 'Stage 2+3 本地测试邀请码', createdByAdminId: adminUser.id },
    create: { code: 'SKY-STAGE3', disabled: false, maxUses: 100, description: 'Stage 2+3 本地测试邀请码', createdByAdminId: adminUser.id }
  });

  await prisma.scoreRule.upsert({
    where: { code: 'landing-hard-vs' },
    update: {},
    create: {
      code: 'landing-hard-vs',
      name: '硬着陆垂直速度阈值',
      category: 'landing',
      penaltyPoints: 10,
      config: { thresholdFpm: -650, warningFpm: -450 },
      enabled: true
    }
  });

  console.log('Stage 2+3 seed complete (admin/invitation/base models only):', {
    adminUsername,
    adminCallsign,
    adminPasswordHint: 'Use STAGE3_ADMIN_PASSWORD from server/.env',
    invitationCode: 'SKY-STAGE3',
    aircraftModels: [b738.code, b77w.code],
    fleetAircraft: 'no default fleet aircraft seeded',
    dispatch: 'no seed dispatch',
    testPilot: 'removed/cleaned'
  });
}

main()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
