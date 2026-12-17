-- Add Scholarship Engine fields used to map engine records to tracking rows.
ALTER TABLE "Scholarship" ADD COLUMN "externalRecordId" TEXT;
ALTER TABLE "Scholarship" ADD COLUMN "countrySlug" TEXT;

-- Add optional nationality to admission preferences for profile-based matching.
ALTER TABLE "AdmissionPreferences" ADD COLUMN "nationality" TEXT;

CREATE UNIQUE INDEX "Scholarship_externalRecordId_key" ON "Scholarship"("externalRecordId");
