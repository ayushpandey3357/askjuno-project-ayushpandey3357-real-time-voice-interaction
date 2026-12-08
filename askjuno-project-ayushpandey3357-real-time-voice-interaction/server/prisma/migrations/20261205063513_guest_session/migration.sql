-- CreateTable
CREATE TABLE "GuestSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "fullName" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "programmeLevel" TEXT,
    "preferredCourse" TEXT,
    "examinationName" TEXT,
    "marks" REAL,
    "passingYear" TEXT,
    "entranceExam" TEXT,
    "entranceScore" REAL,
    "destination" TEXT,
    "preferredCountry" TEXT,
    "preferredState" TEXT,
    "preferredCity" TEXT,
    "annualTuitionBudget" REAL,
    "totalBudget" REAL,
    "accommodationType" TEXT,
    "accommodationBudget" REAL,
    "services" TEXT,
    "needsScholarship" BOOLEAN NOT NULL DEFAULT false,
    "currentStep" TEXT NOT NULL DEFAULT 'destination',
    "completedSteps" TEXT NOT NULL DEFAULT '',
    "savedCollegeIds" TEXT NOT NULL DEFAULT '',
    "comparedCollegeIds" TEXT NOT NULL DEFAULT '',
    "scholarshipIds" TEXT NOT NULL DEFAULT '',
    "recommendationIds" TEXT NOT NULL DEFAULT '',
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "GuestSession_email_idx" ON "GuestSession"("email");

-- CreateIndex
CREATE INDEX "GuestSession_expiresAt_idx" ON "GuestSession"("expiresAt");
