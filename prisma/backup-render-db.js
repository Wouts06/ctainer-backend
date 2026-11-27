// Full backup of the old Render database to a single JSON file, before deleting it.
// Run from freight-backend/ with: node prisma/backup-render-db.js
// Requires SOURCE_DATABASE_URL to still be set in freight-backend/.env

import { PrismaClient } from '@prisma/client';
import fs from 'fs';
import 'dotenv/config';

const SOURCE_URL = process.env.SOURCE_DATABASE_URL;

if (!SOURCE_URL) {
  console.error('SOURCE_DATABASE_URL not found in freight-backend/.env');
  process.exit(1);
}

const source = new PrismaClient({ datasourceUrl: SOURCE_URL });

async function main() {
  console.log('Backing up Render database...\n');

  const backup = {};
  const tables = [
    'branch', 'agent', 'user', 'manifest', 'agentWaybill',
    'clearanceEvent', 'manifestWaybill', 'clearanceException', 'pushToken',
  ];

  for (const table of tables) {
    const rows = await source[table].findMany();
    backup[table] = rows;
    console.log(`  ${table}: ${rows.length} rows`);
  }

  const filename = `render-db-backup-${new Date().toISOString().slice(0, 10)}.json`;
  fs.writeFileSync(filename, JSON.stringify(backup, null, 2));
  console.log(`\nSaved to ${filename}`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => source.$disconnect());
