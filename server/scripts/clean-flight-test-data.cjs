const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const tables = [
  'flight_evaluations',
  'landing_reports',
  'flight_events',
  'telemetry_points',
  'acars_sessions',
  'monitoring_score_items',
  'monitoring_reports',
  'monitoring_samples',
  'monitoring_events',
  'monitoring_sessions',
  'dispatch_abnormal_reports',
  'dispatches',
  'flight_schedule_allowed_aircraft',
  'flight_schedules'
];

async function tableExists(table) {
  const result = await prisma.$queryRawUnsafe(
    `SELECT to_regclass('public.${table}') AS name`
  );
  return Boolean(result?.[0]?.name);
}

async function count(table) {
  if (!(await tableExists(table))) return null;
  const result = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*)::int AS count FROM public.${table}`
  );
  return result[0].count;
}

async function run() {
  console.log('Before clean:');
  for (const table of tables) {
    const c = await count(table);
    if (c !== null) console.log(`${table}: ${c}`);
  }

  console.log('\nCleaning...');

  for (const table of tables) {
    if (await tableExists(table)) {
      await prisma.$executeRawUnsafe(`DELETE FROM public.${table}`);
      console.log(`deleted ${table}`);
    }
  }

  console.log('\nAfter clean:');
  for (const table of tables) {
    const c = await count(table);
    if (c !== null) console.log(`${table}: ${c}`);
  }
}

run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
