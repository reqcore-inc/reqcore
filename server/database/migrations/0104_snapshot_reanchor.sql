-- Intentionally empty.
--
-- Migrations 0090 to 0103 were written by hand and shipped without drizzle-kit
-- meta snapshots, so the snapshot chain stopped at 0089 while the schema moved
-- on. This migration exists only so that meta/0104_snapshot.json re-anchors the
-- chain to the real schema; without it the next `drizzle-kit generate` would
-- re-emit every table, type and column from 0090 to 0103 and fail on deploy.
--
-- The generated DDL was verified to match 0090 to 0103 exactly (84 objects,
-- no drops, no renames) before being removed from this file.

SELECT 1;
