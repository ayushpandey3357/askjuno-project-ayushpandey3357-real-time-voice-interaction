// ============================================================================
// ASK JUNO — Prisma client singleton
// ============================================================================
// The client talks to PostgreSQL through the `pg` driver adapter, so the
// network connection is made by Node, not by Prisma's own engine. Node tries
// IPv4 and IPv6 together, so hosts without outbound IPv6 (Render's free plan)
// still reach the dual-stack Neon host. Prisma's engine tried IPv6 only and
// failed with P1001 there.
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });

// One shared PrismaClient across the process (avoids exhausting connections).
const globalForPrisma = globalThis;

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === 'production' ? ['error'] : ['error', 'warn'],
  });

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
