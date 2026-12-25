-- Optional schedules on existing templates. Fixed habits remain unchanged.
SET LOCAL lock_timeout = '5s';
ALTER TABLE "habit_templates" ADD COLUMN IF NOT EXISTS "schedule" JSONB;
