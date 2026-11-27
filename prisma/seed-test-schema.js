// Seed the ctainer_test schema with data from the September backup JSON.
// Run from freight-backend/ with: node prisma/seed-test-schema.js
// Uses DATABASE_URL from .env (should already point at ?schema=ctainer_test)

import { PrismaClient } from '@prisma/client';
import fs from 'fs';
import 'dotenv/config';

const DB_URL = process.env.DATABASE_URL;

if (!DB_URL || !DB_URL.includes('ctainer_test')) {
  console.error('Refusing to run: DATABASE_URL does not look like it targets ctainer_test.');
  console.error('Check freight-backend/.env before running this.');
  process.exit(1);
}

const prisma = new PrismaClient({ datasourceUrl: DB_URL });

async function copy(label, model, data) {
  if (!data || data.length === 0) {
    console.log(`  ${label}: 0 rows (skipping)`);
    return;
  }
  await prisma[model].createMany({ data, skipDuplicates: true });
  console.log(`  ${label}: inserted ${data.length} rows`);
}

async function main() {
  const backupFile = process.argv[2] || 'render-db-backup-2026-09-23.json';
  if (!fs.existsSync(backupFile)) {
    console.error(`Backup file not found: ${backupFile}`);
    process.exit(1);
  }
  const backup = JSON.parse(fs.readFileSync(backupFile, 'utf-8'));

  console.log(`Seeding ctainer_test from ${backupFile}\n`);

  console.log('[1/9] branches');
  await copy('branches', 'branch', backup.branch);

  console.log('[2/9] agents');
  await copy('agents', 'agent', backup.agent);

  console.log('[3/9] users');
  await copy('users', 'user', backup.user);

  console.log('[4/9] manifests');
  await copy('manifests', 'manifest', backup.manifest);

  console.log('[5/9] agent waybills');
  await copy('agentWaybills', 'agentWaybill', backup.agentWaybill);

  console.log('[6/9] clearance events');
  // The backup JSON doesn't carry the manifest<->event join data (that lived
  // only in the live DB's relation table), so events are seeded without their
  // manifest links. That's fine for testing new features unrelated to that link;
  // say the word if you need those relinked too and I'll adjust this.
  await copy('clearanceEvents', 'clearanceEvent', backup.clearanceEvent);

  console.log('[7/9] manifest waybills (join table)');
  await copy('manifestWaybills', 'manifestWaybill', backup.manifestWaybill);

  console.log('[8/9] clearance exceptions');
  await copy('clearanceExceptions', 'clearanceException', backup.clearanceException);

  console.log('[9/9] push tokens');
  await copy('pushTokens', 'pushToken', backup.pushToken);

  console.log('\nDone. ctainer_test now has a working copy of your September data.');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
