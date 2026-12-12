-- Clear department and hiring-team grants left behind by member removal.
--
-- department_member and job_member cascade on `user` and `organization` delete
-- but not on losing membership (0099_departments_and_hiring_teams.sql), and
-- until now nothing deleted them when someone was removed from an org. The
-- surviving rows are not inert: buildAccessContext() (server/utils/access.ts)
-- looks them up by (user_id, organization_id) without asking when the
-- membership was created, so re-inviting the same person under a narrower org
-- role silently hands back the read access of their old grant. They are also
-- personal data for someone who is no longer in the workspace.
--
-- Going forward the `afterRemoveMember` hook and the /organization/leave branch
-- in server/api/auth/[...all].ts do this; this is the one-off for rows that are
-- already orphaned. Pending rows (user_id null) are left alone — those belong
-- to an invitation, not to a membership.

DELETE FROM "department_member" dm
WHERE dm."user_id" IS NOT NULL
	AND NOT EXISTS (
		SELECT 1 FROM "member" m
		WHERE m."organization_id" = dm."organization_id"
			AND m."user_id" = dm."user_id"
	);--> statement-breakpoint

DELETE FROM "job_member" jm
WHERE jm."user_id" IS NOT NULL
	AND NOT EXISTS (
		SELECT 1 FROM "member" m
		WHERE m."organization_id" = jm."organization_id"
			AND m."user_id" = jm."user_id"
	);
