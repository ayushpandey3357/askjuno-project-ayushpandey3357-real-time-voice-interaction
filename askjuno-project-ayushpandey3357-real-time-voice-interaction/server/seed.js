// ============================================================================
// ASK JUNO — database seed script
// ============================================================================
// Populates the scholarships catalogue table. Run with: npm run seed
// ============================================================================
import { prisma } from './db.js';
import { SCHOLARSHIP_SEED } from './catalog.js';

async function main() {
  console.log('Seeding scholarships…');
  for (const s of SCHOLARSHIP_SEED) {
    await prisma.scholarship.upsert({
      where: { name: s.name },
      update: {},
      create: s,
    });
  }
  const count = await prisma.scholarship.count();
  console.log(`✓ Seeded scholarships. Total in DB: ${count}`);
}

main()
  .catch((e) => {
    console.error('Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
