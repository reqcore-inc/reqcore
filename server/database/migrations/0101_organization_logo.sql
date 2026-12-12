-- The organization's profile picture (shared/organization-logo.ts).
--
-- `organization.logo` already existed — it is the Better Auth column the career
-- pages and the dashboard read — but nothing in the app could ever fill it, and
-- a URL is no handle on the object behind it. The storage key lives here so
-- replacing or removing the picture can delete the S3 object it replaced.

ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "logo_storage_key" text;
