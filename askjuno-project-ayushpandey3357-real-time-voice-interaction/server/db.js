// ============================================================================
// ASK JUNO — Prisma client singleton
// ============================================================================
import { PrismaClient } from '@prisma/client';

// One shared PrismaClient across the process (avoids exhausting connections).
const globalForPrisma = globalThis;

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    log: process.env.NODE_ENV === 'production' ? ['error'] : ['error', 'warn'],
  });

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
