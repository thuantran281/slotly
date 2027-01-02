-- Row-level security (BL-12) for tenant-owned tables.
--
-- The application connection remains the owner/migration role (which may have
-- BYPASSRLS), but application transactions intentionally drop into the
-- NOLOGIN `slotly_app` role and set transaction-local context:
--   app.business_id = '<tenant id>'  -> tenant isolation
--   app.bypass_rls  = 'on'           -> explicit admin/system operations
--
-- Both settings are transaction-local, so Neon/PgBouncer pooled connections
-- cannot leak tenant context between requests.

DO $$
DECLARE
  existing_role RECORD;
BEGIN
  SELECT rolsuper, rolbypassrls
  INTO existing_role
  FROM pg_roles
  WHERE rolname = 'slotly_app';

  IF NOT FOUND THEN
    CREATE ROLE slotly_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
  ELSIF existing_role.rolsuper OR existing_role.rolbypassrls THEN
    RAISE EXCEPTION 'Role slotly_app must not be SUPERUSER or have BYPASSRLS';
  END IF;
END
$$;

-- The role that applies migrations (and owns the tables) must be able to
-- SET LOCAL ROLE slotly_app in application transactions.
DO $$
BEGIN
  EXECUTE format('GRANT slotly_app TO %I', current_user);
END
$$;

GRANT USAGE ON SCHEMA public TO slotly_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  "Business",
  "User",
  "Stylist",
  "Service",
  "StylistService",
  "AvailabilityRule",
  "TimeOff",
  "Customer",
  "Booking",
  "EmailOutbox",
  "RateLimitBucket"
TO slotly_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO slotly_app;

-- Keep future tables owned by the migration role accessible to the app role.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO slotly_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO slotly_app;

CREATE OR REPLACE FUNCTION app_current_business_id()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT nullif(current_setting('app.business_id', true), '')
$$;

CREATE OR REPLACE FUNCTION app_rls_bypass()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT current_setting('app.bypass_rls', true) = 'on'
$$;

-- Business: only the current tenant row is visible unless bypassed.
ALTER TABLE "Business" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Business" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Business"
  FOR ALL
  USING (app_rls_bypass() OR "id" = app_current_business_id())
  WITH CHECK (app_rls_bypass() OR "id" = app_current_business_id());

-- Directly tenant-owned rows.
ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "User" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "User"
  FOR ALL
  USING (
    app_rls_bypass()
    OR "businessId" = app_current_business_id()
  )
  WITH CHECK (
    app_rls_bypass()
    OR "businessId" = app_current_business_id()
  );

ALTER TABLE "Stylist" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Stylist" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Stylist"
  FOR ALL
  USING (
    app_rls_bypass()
    OR "businessId" = app_current_business_id()
  )
  WITH CHECK (
    app_rls_bypass()
    OR "businessId" = app_current_business_id()
  );

ALTER TABLE "Service" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Service" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Service"
  FOR ALL
  USING (
    app_rls_bypass()
    OR "businessId" = app_current_business_id()
  )
  WITH CHECK (
    app_rls_bypass()
    OR "businessId" = app_current_business_id()
  );

ALTER TABLE "Customer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Customer" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Customer"
  FOR ALL
  USING (
    app_rls_bypass()
    OR "businessId" = app_current_business_id()
  )
  WITH CHECK (
    app_rls_bypass()
    OR "businessId" = app_current_business_id()
  );

ALTER TABLE "Booking" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Booking" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Booking"
  FOR ALL
  USING (
    app_rls_bypass()
    OR "businessId" = app_current_business_id()
  )
  WITH CHECK (
    app_rls_bypass()
    OR "businessId" = app_current_business_id()
  );

ALTER TABLE "EmailOutbox" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EmailOutbox" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "EmailOutbox"
  FOR ALL
  USING (
    app_rls_bypass()
    OR "businessId" = app_current_business_id()
  )
  WITH CHECK (
    app_rls_bypass()
    OR "businessId" = app_current_business_id()
  );

-- Child tables resolve their tenant through the owning Stylist (and, for
-- assignments, also require the Service to belong to the same tenant).
ALTER TABLE "StylistService" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StylistService" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "StylistService"
  FOR ALL
  USING (
    app_rls_bypass()
    OR EXISTS (
      SELECT 1
      FROM "Stylist" s
      WHERE s."id" = "StylistService"."stylistId"
        AND s."businessId" = app_current_business_id()
    )
  )
  WITH CHECK (
    app_rls_bypass()
    OR (
      EXISTS (
        SELECT 1
        FROM "Stylist" s
        WHERE s."id" = "StylistService"."stylistId"
          AND s."businessId" = app_current_business_id()
      )
      AND EXISTS (
        SELECT 1
        FROM "Service" sv
        WHERE sv."id" = "StylistService"."serviceId"
          AND sv."businessId" = app_current_business_id()
      )
    )
  );

ALTER TABLE "AvailabilityRule" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AvailabilityRule" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "AvailabilityRule"
  FOR ALL
  USING (
    app_rls_bypass()
    OR EXISTS (
      SELECT 1
      FROM "Stylist" s
      WHERE s."id" = "AvailabilityRule"."stylistId"
        AND s."businessId" = app_current_business_id()
    )
  )
  WITH CHECK (
    app_rls_bypass()
    OR EXISTS (
      SELECT 1
      FROM "Stylist" s
      WHERE s."id" = "AvailabilityRule"."stylistId"
        AND s."businessId" = app_current_business_id()
    )
  );

ALTER TABLE "TimeOff" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TimeOff" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "TimeOff"
  FOR ALL
  USING (
    app_rls_bypass()
    OR EXISTS (
      SELECT 1
      FROM "Stylist" s
      WHERE s."id" = "TimeOff"."stylistId"
        AND s."businessId" = app_current_business_id()
    )
  )
  WITH CHECK (
    app_rls_bypass()
    OR EXISTS (
      SELECT 1
      FROM "Stylist" s
      WHERE s."id" = "TimeOff"."stylistId"
        AND s."businessId" = app_current_business_id()
    )
  );
