// One-shot data copy: Render Postgres -> Supabase Postgres
// Run this from freight-backend/ with:  node prisma/migrate-to-supabase.js
//
// Requires two env vars (add temporarily to freight-backend/.env, remove after):
//   SOURCE_DATABASE_URL   -> the current Render DATABASE_URL
//   TARGET_DATABASE_URL   -> your Supabase connection string (direct, port 5432, not the pooler)
//
// Run this ONLY after `npx prisma migrate deploy` has already been run against
// TARGET_DATABASE_URL once (so the schema exists on Supabase), and ONLY while
// the backend is stopped / not accepting writes against Render.

import { PrismaClient } from '@prisma/client';
import 'dotenv/config';

const SOURCE_URL = process.env.SOURCE_DATABASE_URL;
const TARGET_URL = process.env.TARGET_DATABASE_URL;

if (!SOURCE_URL || !TARGET_URL) {
  console.error('Set SOURCE_DATABASE_URL and TARGET_DATABASE_URL in freight-backend/.env first.');
  process.exit(1);
}

if (SOURCE_URL === TARGET_URL) {
  console.error('SOURCE_DATABASE_URL and TARGET_DATABASE_URL are identical — refusing to run.');
  process.exit(1);
}

const source = new PrismaClient({ datasourceUrl: SOURCE_URL });
const target = new PrismaClient({ datasourceUrl: TARGET_URL });

async function copy(label, model, data) {
  if (data.length === 0) {
    console.log(`  ${label}: 0 rows (skipping)`);
    return;
  }
  await target[model].createMany({ data, skipDuplicates: true });
  console.log(`  ${label}: copied ${data.length} rows`);
}

async function main() {
  console.log('Copying Render -> Supabase\n');

  console.log('[1/9] branches');
  await copy('branches', 'branch', await source.branch.findMany());

  console.log('[2/9] agents');
  await copy('agents', 'agent', await source.agent.findMany());

  console.log('[3/9] users');
  await copy('users', 'user', await source.user.findMany());

  console.log('[4/9] manifests');
  await copy('manifests', 'manifest', await source.manifest.findMany());

  console.log('[5/9] agent waybills');
  await copy('agentWaybills', 'agentWaybill', await source.agentWaybill.findMany());

  console.log('[6/9] clearance events');
  const events = await source.clearanceEvent.findMany({
    include: { manifests: { select: { id: true } } },
  });
  await copy(
    'clearanceEvents',
    'clearanceEvent',
    events.map(({ manifests, ...rest }) => rest)
  );

  console.log('[7/9] manifest waybills (join table)');
  await copy('manifestWaybills', 'manifestWaybill', await source.manifestWaybill.findMany());

  console.log('[8/9] clearance exceptions');
  await copy('clearanceExceptions', 'clearanceException', await source.clearanceException.findMany());

  console.log('[9/9] push tokens');
  await copy('pushTokens', 'pushToken', await source.pushToken.findMany());

  console.log('\nRelinking clearanceEvent <-> manifest (implicit many-to-many)...');
  let relinked = 0;
  for (const ev of events) {
    if (ev.manifests.length > 0) {
      await target.clearanceEvent.update({
        where: { id: ev.id },
        data: { manifests: { connect: ev.manifests.map((m) => ({ id: m.id })) } },
      });
      relinked++;
    }
  }
  console.log(`  relinked ${relinked} events`);

  console.log('\nVerifying row counts (source vs target)...');
  const models = [
    'branch', 'agent', 'user', 'manifest', 'agentWaybill',
    'clearanceEvent', 'manifestWaybill', 'clearanceException', 'pushToken',
  ];
  let mismatch = false;
  for (const m of models) {
    const [srcCount, tgtCount] = await Promise.all([source[m].count(), target[m].count()]);
    const ok = srcCount === tgtCount ? 'OK' : 'MISMATCH';
    if (srcCount !== tgtCount) mismatch = true;
    console.log(`  ${m}: source=${srcCount} target=${tgtCount} ${ok}`);
  }

  console.log(mismatch ? '\nRow count mismatch — do not cut over yet.' : '\nAll counts match. Safe to flip DATABASE_URL.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await source.$disconnect();
    await target.$disconnect();
  });
