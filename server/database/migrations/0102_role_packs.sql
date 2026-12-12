-- Role packs: extra concurrent-role slots bought on top of the plan's cap
-- (shared/billing.ts — ROLE_PACK_SIZE, activeRoleLimitForTier).
--
-- The gap from Start to Volum is 2.8x for a customer who may only need a fourth
-- open role. A pack sells that fourth role instead of losing the upsell, and the
-- pack ceiling keeps the ladder monotone: at nine roles Volum is cheaper than
-- Start plus packs, which is the point at which the tier upgrade sells itself.
--
-- A plain slot count rather than a pack count: packs come in fixed sizes per
-- tier, are provisioned by hand alongside the plan, and the runtime only needs
-- to know how many extra roles the subscription paid for. Existing rows default
-- to 0, so nobody's cap changes when this lands.

ALTER TABLE "subscription" ADD COLUMN IF NOT EXISTS "extra_role_slots" integer DEFAULT 0 NOT NULL;
