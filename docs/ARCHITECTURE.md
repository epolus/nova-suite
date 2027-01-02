# Nova Suite — Architecture

## Overview

Nova Suite follows a monolithic-but-modular architecture. A single Express server exposes all API endpoints, backed by PostgreSQL for persistence and Temporal for long-running workflows. The modular route structure makes it straightforward to extract services later if needed.

```
┌─────────────┐     ┌─────────────┐     ┌──────────────┐
│   Caddy     │────▶│ Nova Engine │────▶│ PostgreSQL   │
│ (reverse    │     │ (Express +  │     │(RLS enabled) │
│  proxy)     │     │  TypeScript)│     └──────────────┘
└─────────────┘     │             │
       │            │             │────▶┌──────────────┐
       │            └─────────────┘     │  Temporal    │
       ▼                                │ (workflows)  │
┌─────────────┐     ┌─────────────┐     └──────▲───────┘
│  Nova Web   │     │ Nova Worker │────────────┘
│ (React SPA) │     │ (activities)│
└─────────────┘     └─────────────┘
```

## Multi-Tenancy Strategy

### Row-Level Security (RLS)

Every tenant-scoped table has RLS policies enabled and forced. **FORCE ROW LEVEL SECURITY does not apply to superusers.** The Postgres bootstrap role (`POSTGRES_USER`, typically `nova_app`) is a superuser so it can run init scripts. Temporal connects as `TEMPORAL_DB_USER` (`temporal`), a non-superuser role with `CREATEDB`. `nova-engine` and `nova-worker` must connect as `POSTGRES_APP_USER` (`nova_runtime`): `NOSUPERUSER NOBYPASSRLS`. Both processes refuse to start if the connected role can bypass RLS.

The application sets session-level GUC variables at the start of each request:

```sql
SELECT set_tenant_context(tenant_id, user_id, user_role);
```

After this call, all subsequent queries in that connection are automatically filtered by tenant. This provides defense-in-depth — even if application code has a bug, the database prevents cross-tenant data access.

### RLS Policy Examples

```sql
-- Users see only their own requests; fulfillers and admins see all
CREATE POLICY tenant_isolation_requests ON requests
  FOR ALL USING (
    tenant_id = current_tenant_id()
    AND (
      current_user_role() IN ('admin', 'fulfiller')
      OR requester_id = current_user_id()
    )
  );
```

### Tenant resolution

Password login, SSO, and the public theme resolve the tenant from `X-Tenant-Slug`, a tenant subdomain, or an exact `tenants.host` match. When none of those match, the request uses `NOVA_PRIMARY_TENANT_ID`. Suspended and offboarded tenants reject sign-in.

A user with `platform_admin` can list and manage tenants under `/api/platform/tenants`. Sending `X-Act-As-Tenant` switches that request onto another tenant, and the switch is audited.

### Why Not Schema-Per-Tenant?

- RLS is simpler to manage (one schema, one migration path)
- Better resource utilization (shared connection pool)
- Scales to thousands of tenants without operational overhead
- PostgreSQL RLS is battle-tested and performant

## Database Design

### No ORM — Why?

1. **Performance**: Direct control over every query
2. **Transparency**: See exactly what SQL runs (critical for debugging)
3. **RLS Compatibility**: ORMs don't handle session-level RLS well
4. **Simplicity**: One less abstraction layer to debug

### Key Tables

| Table                  | Purpose                                    |
|------------------------|--------------------------------------------|
| `tenants`              | Tenant organizations, status, slug, and optional host |
| `tenant_provider_settings` | Tenant-scoped OIDC, SMTP, AI, and LDAP provider configuration |
| `users` / `roles`      | Authenticated users and role membership    |
| `service_categories`   | Catalog organization                       |
| `service_items`        | Requestable services with dynamic forms    |
| `requests`             | User submissions through the portal        |
| `incidents`            | Fulfiller work items with SLA tracking     |
| `incident_journal`     | Activity log (comments, state changes)     |
| `major_incidents`      | Declared major incidents and war-room data |
| `changes` / `standard_changes` | Change records and reusable templates |
| `problems` / `known_errors` | Problem records and the known-error store |
| `assets` / `asset_assignments` | IT assets, CI link, assign/return history |
| `improvements`         | Continual improvement register             |
| `events` / `alerts` / `alert_definitions` | Monitoring ingest and alert episodes |
| `rota_shifts`          | On-call coverage windows per assignment group |
| `ci_classes`           | Extensible CI type definitions             |
| `configuration_items`  | Actual infrastructure items                |
| `ci_relationships`     | Dependency graph between CIs               |
| `ci_history`           | Audit trail for CI changes                 |
| `sla_definitions` / `business_calendars` | Customer SLA and business hours |
| `assignment_groups`    | Groups, including optional OLA targets     |
| `priority_matrix`      | Impact × Urgency → Priority mapping        |

### Indexes

Every table has:
- Primary key index (automatic)
- Tenant ID index (for RLS filter performance)
- Business-specific indexes (status, assignment, SLA due dates)

## Authentication & Authorization

### JWT Flow

1. User sends `POST /api/auth/login` with email + password, binds against LDAP, or completes OIDC SSO
2. Server verifies the first factor. If MFA is enabled or required, it returns an MFA challenge instead of a session. Otherwise it creates a `user_sessions` row
3. Server signs an **RS256** JWT containing `{id, tenant_id, email, display_name, roles, sid}` and returns it as `token` for API clients. The web app instead receives the session id in the httpOnly `nova_session` cookie; the token is not stored in the cookie
4. The browser sends the cookie automatically. API clients send `Authorization: Bearer <token>`
5. A Bearer token is verified with the RSA public key, then `resolve_session_access` confirms the session is live. A cookie is looked up with `lookup_session_user` (there is no token to verify). Both paths reject a revoked session or an inactive user and load current roles from the database
6. Cookie-authenticated writes must pass the same-origin check (`Origin`/`Referer` against the API host and `TRUSTED_ORIGINS`)
7. RLS middleware sets tenant context on the database connection
8. `POST /api/auth/logout` revokes the session; deactivation, admin lock and admin password reset revoke all of the user's sessions

### OIDC Provider Config

SSO provider behavior uses tenant-stored OIDC settings when present, otherwise the process environment. LDAP / Active Directory and TOTP MFA are documented in [LDAP_MFA.md](./LDAP_MFA.md). Tenant LDAP settings live in `tenant_provider_settings` with kind `ldap`.

- `OIDC_ISSUER`
- `OIDC_CLIENT_ID`
- `OIDC_CLIENT_SECRET`
- `OIDC_REDIRECT_URI`
- `OIDC_PROVIDER_NAME`
- `OIDC_SCOPE`

This supports Google and Microsoft Entra ID without code-path changes.

### Role Hierarchy

| Role | Capabilities |
|------|--------------|
| `admin` | Everything: users, catalog, CMDB, all practice queues |
| `fulfiller` | Incidents, CMDB, request approval, journal entries |
| `user` | Browse catalog, submit requests, view own requests |
| `platform_admin` | MSP tenant lifecycle: provision, suspend, offboard, export, and switch tenants |
| Practice roles | Examples: `change_manager`, `problem`, `major_incident_manager`, `configuration_manager`, `event_operator` (alert queue), `event_manager` (alert definitions), `data_manager` (retention jobs), `on_call_admin` (manage rota shifts), `on_call` (view rota / be scheduled). Assign under Admin → Roles. |

## API Design Principles

1. **RESTful**: Standard HTTP methods and status codes
2. **Consistent Errors**: All errors return `{error, code, details?}`
3. **Validation First**: Zod schemas validate every input before processing
4. **Pagination**: All list endpoints support `?page=1&limit=20`
5. **Filtering**: Query parameters for common filters (status, assignment, etc.)
6. **OpenAPI**: Full Swagger documentation at `/docs`

## Error Handling

```
Request → Zod Validation → Business Logic → Database
            ↓                    ↓              ↓
         400 + details      AppError(4xx)   500 (logged)
```

All errors flow through the global error handler which:
- Converts Zod errors to structured 400 responses
- Passes through AppError instances with their status codes
- Catches unknown errors, logs them, returns generic 500

## CMDB Architecture

### Extensible CI Classes

CI classes define the schema for configuration items:

```json
{
  "name": "database_server",
  "attributes": {
    "engine": {"type": "string"},
    "version": {"type": "string"},
    "max_connections": {"type": "integer"}
  }
}
```

Configuration items store their class-specific data in a JSONB `attributes` column, validated against the class schema.

### Relationship Graph

CI relationships form a directed graph. The `cmdb_impact_analysis` function performs recursive traversal to compute blast radius:

```
                    ┌──────────┐
                    │ Firewall │
                    └────▲─────┘
                         │ connected_to
            ┌────────────┼────────────┐
            │                         │
      ┌─────┴──────┐           ┌──────┴─────┐
      │ Web Srv 1  │           │ Web Srv 2  │
      └─────▲──────┘           └──────▲─────┘
            │ runs_on                 │ runs_on
            └────────────┬────-───────┘
                   ┌─────┴─────┐
                   │ Nova API  │──depends_on──▶ PostgreSQL
                   └───────────┘
```

Querying impact analysis on PostgreSQL returns Nova API and any CI that depends on Nova API — the blast radius if PostgreSQL goes down.

## Deployment Architecture

See [HIGH_AVAILABILITY.md](HIGH_AVAILABILITY.md) for production deployment patterns including Docker Swarm and Kubernetes configurations.
