// Quick check: what are the most recent clearance events on the OLD Render database?
import { PrismaClient } from '@prisma/client';
import 'dotenv/config';

const SOURCE_URL = process.env.SOURCE_DATABASE_URL;

if (!SOURCE_URL) {
  console.error('SOURCE_DATABASE_URL not found in freight-backend/.env');
  process.exit(1);
}

const source = new PrismaClient({ datasourceUrl: SOURCE_URL });

async function main() {
  const events = await source.clearanceEvent.findMany({
    orderBy: { createdAt: 'desc' },
    take: 5,
    select: { id: true, agentWaybill: true, status: true, createdAt: true },
  });
  console.log('Most recent clearance events on Render (old database):');
  console.table(events);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => source.$disconnect());
