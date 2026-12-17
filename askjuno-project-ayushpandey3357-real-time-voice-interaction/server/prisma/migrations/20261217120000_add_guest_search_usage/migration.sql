-- Persist anonymous guest search counters across browser sessions and server restarts.
CREATE TABLE "GuestSearchUsage" (
    "id" TEXT NOT NULL,
    "searchCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GuestSearchUsage_pkey" PRIMARY KEY ("id")
);
