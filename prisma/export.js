import { PrismaClient } from '@prisma/client';
import fs from 'fs';

const prisma = new PrismaClient();

async function main() {
  const data = await prisma.clearanceEvent.findMany();

  if (!data || data.length === 0) {
    console.log('No data found.');
    return;
  }

  // 🔹 Extract headers (column names)
  const headers = Object.keys(data[0]);

  // 🔹 Convert rows to TSV
  const rows = data.map(row =>
    headers.map(field => {
      let value = row[field];

      // Handle null/undefined
      if (value === null || value === undefined) return '';

      // Convert objects/arrays to JSON string
      if (typeof value === 'object') {
        value = JSON.stringify(value);
      }

      // Escape tabs and newlines
      return String(value)
        .replace(/\t/g, ' ')
        .replace(/\n/g, ' ');
    }).join('\t')
  );

  // 🔹 Combine headers + rows
  const tsv = [headers.join('\t'), ...rows].join('\n');

  // 🔹 Write file
  fs.writeFileSync('events.tsv', tsv);

  console.log('✅ TSV export complete: events.tsv');
}

main()
  .catch(console.error)
  .finally(async () => {
    await prisma.$disconnect();
  });