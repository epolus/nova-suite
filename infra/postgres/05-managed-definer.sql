-- SPDX-License-Identifier: AGPL-3.0-only
-- Managed Postgres (RDS / Azure Flexible Server) cannot use a real superuser.
-- nova_definer owns SECURITY DEFINER helpers and is allowed through FORCE RLS
-- by policy, so login/session lookups still work without BYPASSRLS.
-- Idempotent: safe to re-run after migrations that add tables or functions.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nova_definer') THEN
    CREATE ROLE nova_definer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    -- Some managed servers reject explicit NOSUPERUSER/NOBYPASSRLS clauses.
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nova_definer') THEN
      CREATE ROLE nova_definer NOLOGIN;
    END IF;
END
$$;

DO $$
BEGIN
  EXECUTE format('GRANT nova_definer TO %I', current_user);
EXCEPTION
  WHEN OTHERS THEN
    NULL;
END
$$;

GRANT USAGE, CREATE ON SCHEMA public TO nova_definer;
GRANT ALL ON ALL TABLES IN SCHEMA public TO nova_definer;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO nova_definer;
GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO nova_definer;

DO $$
DECLARE
  tbl record;
BEGIN
  FOR tbl IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND c.relrowsecurity
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS nova_definer_all ON %I', tbl.relname);
    EXECUTE format(
      'CREATE POLICY nova_definer_all ON %I FOR ALL TO nova_definer USING (true) WITH CHECK (true)',
      tbl.relname
    );
  END LOOP;
END
$$;

DO $$
DECLARE
  obj record;
BEGIN
  FOR obj IN
    SELECT n.nspname, c.relname, c.relkind
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'S')
      AND pg_get_userbyid(c.relowner) <> 'nova_definer'
      AND NOT (
        c.relkind = 'S'
        AND EXISTS (
          SELECT 1
          FROM pg_depend d
          WHERE d.objid = c.oid
            AND d.classid = 'pg_class'::regclass
            AND d.deptype IN ('a', 'i')
        )
      )
  LOOP
    IF obj.relkind = 'S' THEN
      EXECUTE format('ALTER SEQUENCE %I.%I OWNER TO nova_definer', obj.nspname, obj.relname);
    ELSIF obj.relkind = 'v' THEN
      EXECUTE format('ALTER VIEW %I.%I OWNER TO nova_definer', obj.nspname, obj.relname);
    ELSIF obj.relkind = 'm' THEN
      EXECUTE format('ALTER MATERIALIZED VIEW %I.%I OWNER TO nova_definer', obj.nspname, obj.relname);
    ELSE
      EXECUTE format('ALTER TABLE %I.%I OWNER TO nova_definer', obj.nspname, obj.relname);
    END IF;
  END LOOP;

  FOR obj IN
    SELECT p.oid::regprocedure AS signature, p.prokind
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND pg_get_userbyid(p.proowner) <> 'nova_definer'
  LOOP
    IF obj.prokind = 'p' THEN
      EXECUTE format('ALTER PROCEDURE %s OWNER TO nova_definer', obj.signature);
    ELSIF obj.prokind = 'a' THEN
      EXECUTE format('ALTER AGGREGATE %s OWNER TO nova_definer', obj.signature);
    ELSE
      EXECUTE format('ALTER FUNCTION %s OWNER TO nova_definer', obj.signature);
    END IF;
  END LOOP;
END
$$;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO nova_runtime;
-- Keep the same write restrictions as 04-runtime-grants.sql. The GRANT above
-- would otherwise restore tenant, ledger, and audit updates to nova_runtime.
REVOKE INSERT, UPDATE, DELETE ON TABLE tenants FROM nova_runtime;
REVOKE INSERT, UPDATE, DELETE ON TABLE schema_migrations FROM nova_runtime;
REVOKE UPDATE ON TABLE audit_events FROM nova_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO nova_runtime;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO nova_runtime;

ALTER DEFAULT PRIVILEGES FOR ROLE nova_definer IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO nova_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE nova_definer IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO nova_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE nova_definer IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO nova_runtime;
