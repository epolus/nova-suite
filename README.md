<div align="center">
  <img src="packages/nova-web/public/default-logo.svg" width="10%">
<h1>Nova Suite</h1>
</div>


**Open-source IT Service Management (ITSM) platform.**

Nova Suite provides a complete service management solution — service catalog, incidents, major incidents, change and problem management, assets, CMDB, event management, Slack and Teams, continual improvement, workflow automation, SSO, AI assistant, and a modern admin dashboard — all with built-in multi-tenancy and row-level security.

## Screenshots

<p align="center">
  <img src="docs/screenshots/portal.png" alt="Employee self-service portal" width="80%">
  <br>
  <em>Employee self-service portal — search, service catalog, requests, and knowledge base</em>
</p>
<p align="center">
  <img src="docs/screenshots/portal-dark.png" alt="Employee self-service portal" width="80%">
  <br>
  <em>Employee self-service portal — dark mode</em>
</p>
<p align="center">
  <img src="docs/screenshots/agent-dashboard.png" alt="Agent dashboard" width="80%">
  <br>
  <em>Agent console — queue metrics, priority mix, and work assigned to you</em>
</p>
<p align="center">
  <img src="docs/screenshots/agent-dashboard-dark.png" alt="Agent dashboard" width="80%">
  <br>
  <em>Agent console — dark mode</em>
</p>
<p align="center">
  <img src="docs/screenshots/incident-detail.png" alt="Incident detail" width="80%">
  <br>
  <em>Incident detail — assignment, priority, SLA, caller context, and resolution actions</em>
</p>
<p align="center">
  <img src="docs/screenshots/cmdb-ci.png" alt="CMDB configuration item" width="80%">
  <br>
  <em>CMDB configuration item — attributes, relationships, history, and impact analysis</em>
</p>
<p align="center">
  <img src="docs/screenshots/admin-workflow.png" alt="Admin workflow editor" width="80%">
  <br>
  <em>Workflow designer — visual Temporal automation with live JSON sync and test runs</em>
</p>
<p align="center">
  <img src="docs/screenshots/theming.png" alt="Theming and Branding administration with four color presets" width="80%">
  <br>
  <em>Theming administration</em>
</p>

## Features

### User Portal
- Self-service catalog with dynamic request forms and CMDB reference fields
- Shopping cart for multi-item requests
- Approval workflows with manager-based routing
- Real-time request status tracking
- Personal task views (My Todo, My Groups)
- **AI assistant (ESS)** — catalog search, knowledge base lookup, and draft incidents (with confirmation before create)

### Incident Management
- Full incident lifecycle (new → in progress → resolved → closed)
- Response and resolution SLA clocks with pause/resume, bound definitions, and breach actions
- Priority matrix with impact/urgency calculation
- Assignment to users and groups, plus OLA handoff clocks on assignment groups
- On-call rota calendar for assignment groups; alert-created incidents assign to the covering shift when one exists
- Journal / activity log with comments and work notes
- Known-error suggestions from the same CI or service
- Default "active" filter (excludes closed) for efficient triage
- **AI assistant (Agent)** — incident context, KB suggestions, draft work notes, and catalog automation proposals (with confirmation before write)

### Major Incidents, Change, and Problem
- Major incident promote/accept, war room roles, stakeholder cadence, and postmortem actions
- Standard, normal, and emergency changes with risk questionnaire, CAB, conflict checks, and structured post-implementation review
- Standard-change templates whose success rate updates when a change closes
- Problems with RCA fields, recurrence scan, known-error control, and linked incidents

### CMDB and Assets
- Extensible CI classes with parent/child inheritance (child classes inherit parent attributes)
- Class-specific attributes (string, integer, number, boolean)
- Relationship management (depends_on, used_by, runs_on, connected_to, part_of, manages)
- Recursive impact analysis (blast radius) and CI history
- Microsoft Intune and Jamf discovery with optional full-sync retire-missing and cron schedules
- Supplier contracts, software entitlements, and asset spreadsheet import
- IT assets linked to CIs, including purchase, warranty, contract reference, and assign/return history

### Events, Chat, and Improvement
- Alertmanager and generic event ingest into alert episodes (`docs/EVENT_MANAGEMENT.md`)
- On-call rota month grid (`/on-call`) with outside-hours fill from business calendars
- Slack and Teams incident threads with journal replies (`docs/SLACK_TEAMS.md`)
- Continual improvement register with an activity journal

### Administration
- **User Management** — Create, edit, delete users with record navigation; auto-calculated display names (Lastname, Firstname (ID))
- **Organization** — Departments, Cost Centers, Assignment Groups
- **Service Catalog** — Services, Catalog Items with custom fields, Catalog Tasks
- **Process & Automation** — Processes, Workflows (Temporal), SLA Configuration, Alert Definitions, Change Management
- **CMDB** — CI Classes with attribute builder and inheritance
- **Data & Integration** — Data Sources (REST/CSV/DB/Intune with scheduled imports via Temporal), Import History
- **System** — Roles, Theming (colors, logo, app name)
- Organized sub-menu navigation with auto-expand

### Data Tables
- Drag-and-drop column reordering
- Per-column "starts with" filter fields
- Column visibility picker
- Persistent user preferences (columns, sort order) via localStorage
- Server-side pagination for large datasets

### Security & Identity
- Multi-tenant architecture with PostgreSQL Row-Level Security
- MSP tenant lifecycle for `platform_admin`, with tenant resolution by subdomain, host, or slug
- JWT-based authentication
- SSO via OpenID Connect providers (Google-first) with auto-provisioning
- LDAP / Active Directory sign-in and TOTP multi-factor authentication
- Role-based access control (admin, fulfiller, user, plus practice roles such as change_manager, event_operator, event_manager, on_call_admin, and on_call)

## Tech Stack

| Layer          | Technology                              |
|----------------|-----------------------------------------|
| Frontend       | React 19 + TypeScript + Tailwind CSS    |
| Backend        | Node.js 24+ / Express / TypeScript      |
| Validation     | Zod                                     |
| Database       | PostgreSQL 18 with Row-Level Security   |
| Auth           | JWT + OpenID Connect (Google-ready)     |
| Workflows      | Temporal                                |
| Web Server     | Caddy (reverse proxy; TLS at the edge)  |
| Orchestration  | Docker Compose                          |

## Quick Start

```bash
# 1. Clone and configure
git clone <your-repo-url> nova-suite
cd nova-suite
./scripts/setup.sh

# 2. Start everything
docker compose up -d

# 3. Wait ~30 seconds for initialization, then verify
curl http://localhost:4000/health

# 4. Access
# Web UI:        http://localhost (port 80)
# API Docs:      http://localhost/docs
# Temporal UI:   http://localhost:8080
```

### Deploy from published images

To run Nova Suite without cloning or building anything, use the deployment stack. It pulls
prebuilt images from Docker Hub and needs no files from this repository at runtime:

```bash
curl -O https://raw.githubusercontent.com/epolus/nova-suite/main/docker-compose.deploy.yml
curl -o .env https://raw.githubusercontent.com/epolus/nova-suite/main/.env.deploy.example

# Fill in the three required secrets: openssl rand -hex 24
$EDITOR .env

docker compose -f docker-compose.deploy.yml up -d
```

All five components live in one Docker Hub repository, distinguished by a tag prefix
(`engine-`, `web-`, `worker-`, `postgres-`, `proxy-`). Set `NOVA_TAG` to pin a release across
the whole stack. The database schema, RLS policies, runtime role and RS256 session keys are
created automatically on first boot. See [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) for details.

**Default credentials** (quick-fill buttons on the login page; hide in production with `VITE_HIDE_DEMO_LOGIN_CREDENTIALS=true` in `.env`, then rebuild `nova-web`):

| Role                   | Email                    | Password   |
|------------------------|--------------------------|------------|
| Admin                  | `admin@acme.local`       | `admin123` |
| Fulfiller              | `fulfiller@acme.local`   | `admin123` |
| User (Employee)        | `user@acme.local`        | `admin123` |
| Platform admin         | `admin@acme.local`       | `admin123` |

Local Compose loads the scenario demo dataset on an empty database volume.

### Core environment variables

Core env configuration is documented in `docs/ENVIRONMENT.md`.
Use `.env.example` as the baseline and keep deployment manifests aligned with that file.

### Optional AI assistant

The AI assistant is **disabled by default**. Enable it in `.env` and restart `nova-engine`:

```bash
AI_ENABLED=true
AI_DEFAULT_PROVIDER=openai   # openai | azure_openai | ollama | gemini
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-4o-mini
```

For local models via Ollama:

```bash
AI_DEFAULT_PROVIDER=ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=llama3.2
```

See [docs/AI_ASSISTANT.md](docs/AI_ASSISTANT.md) for Azure OpenAI, Gemini, Docker Compose, personas, API, and security notes.

### Optional Google OIDC setup

Set these values in `.env` and restart `nova-engine`:

```bash
OIDC_ISSUER=https://accounts.google.com
OIDC_CLIENT_ID=<google-oauth-client-id>
OIDC_CLIENT_SECRET=<google-oauth-client-secret>
OIDC_REDIRECT_URI=http://localhost/api/auth/sso/callback
OIDC_PROVIDER_NAME=Google
OIDC_SCOPE=openid email profile
OIDC_ALLOWED_EMAIL_DOMAINS=example.com
```

Google OAuth redirect URI must exactly match `OIDC_REDIRECT_URI`.

`OIDC_ALLOWED_EMAIL_DOMAINS` controls who may sign in without an existing SSO link: users whose verified email is in a listed domain are linked to the matching account or provisioned. Leave it empty to allow only already-linked users. See [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md).

### SSO-only mode (disable local password login)

Set this in `.env`:

```bash
AUTH_LOCAL_LOGIN_ENABLED=false
```

When disabled:
- Login page hides local email/password form and demo credentials
- `POST /api/auth/login` is blocked
- SSO remains available via `/api/auth/sso/authorize`

### Optional Microsoft Entra ID OIDC setup

Set these values in `.env` and restart `nova-engine`:

```bash
# Use your tenant ID (GUID) or "common" for multi-tenant apps
OIDC_ISSUER=https://login.microsoftonline.com/<tenant-id>/v2.0
OIDC_CLIENT_ID=<entra-app-client-id>
OIDC_CLIENT_SECRET=<entra-app-client-secret>
OIDC_REDIRECT_URI=http://localhost/api/auth/sso/callback
OIDC_PROVIDER_NAME=Microsoft Entra ID
OIDC_SCOPE=openid profile email
OIDC_ALLOWED_EMAIL_DOMAINS=example.com
```

In Entra app registration, add a Web redirect URI that exactly matches `OIDC_REDIRECT_URI`.

## Services

| Service        | Port  | Description                          |
|----------------|-------|--------------------------------------|
| Caddy          | 80    | Reverse proxy — main entry point (container listens on 8080) |
| Nova Web       | 3000  | React SPA (served via Caddy)         |
| Nova Engine    | 4000  | Backend REST API                     |
| Nova Worker    | —     | Temporal worker (fulfillment, sync, notifications) |
| PostgreSQL     | 5432  | Database                             |
| Temporal       | 7233  | Workflow engine (gRPC)               |
| Temporal UI    | 8080  | Workflow monitoring dashboard        |

## Project Structure

```
nova-suite/
├── packages/
│   ├── nova-engine/              # Backend API
│   │   └── src/
│   │       ├── index.ts          # Express app, Swagger UI, health, metrics
│   │       ├── config.ts         # Environment config
│   │       ├── logger.ts
│   │       ├── api/
│   │       │   ├── routes.ts     # Main router
│   │       │   ├── roles.ts      # Route → role metadata
│   │       │   ├── admin/        # Users, roles, org, catalog admin, imports, ...
│   │       │   ├── ai/           # AI conversations, SSE chat, confirm actions
│   │       │   ├── approvals/    # Approval tasks
│   │       │   ├── assets/
│   │       │   ├── attachments/
│   │       │   ├── auth/         # Login, SSO, session
│   │       │   ├── cart/
│   │       │   ├── catalog/      # Categories, items, task automation config
│   │       │   ├── changes/
│   │       │   ├── cmdb/
│   │       │   ├── config-packages/
│   │       │   ├── credentials/
│   │       │   ├── datasources/
│   │       │   ├── alerts/       # Alert episodes and definitions
│   │       │   ├── import/
│   │       │   ├── improvements/
│   │       │   ├── incidents/
│   │       │   ├── knowledge/
│   │       │   ├── major-incidents/
│   │       │   ├── notifications/
│   │       │   ├── problems/
│   │       │   ├── releases/
│   │       │   ├── reports/
│   │       │   ├── requests/
│   │       │   ├── search/
│   │       │   ├── settings/     # Theme and app settings
│   │       │   ├── temporal/     # Enqueue / inspect workflows
│   │       │   └── webhooks/     # Slack/Teams chat and event ingest
│   │       ├── audit/
│   │       ├── cache/            # Redis + cache metrics
│   │       ├── data/
│   │       │   └── db.ts         # Database pool + RLS helpers
│   │       ├── domain/
│   │       │   ├── schemas.ts    # Zod models + OpenAPI extensions
│   │       │   └── sla.ts
│   │       ├── middleware/       # auth, validation, errors
│   │       ├── ai/               # LLM providers, orchestrator, tools, prompts
│   │       ├── notifications/    # DB-side notification triggers
│   │       ├── observability/    # Prometheus metrics middleware
│   │       ├── openapi/          # OpenAPI 3 spec (registerPaths + generator)
│   │       └── temporal/         # Workflow definitions + start-queue dispatcher
│   ├── nova-web/                 # Frontend SPA (Vite + React)
│   │   └── src/
│   │       ├── main.tsx
│   │       ├── App.tsx
│   │       ├── api/client.ts     # API client + shared types
│   │       ├── components/       # Layout, DataTable, workflow designer, ai/, ...
│   │       ├── hooks/
│   │       ├── context/          # Auth, cart, locale, theme
│   │       ├── i18n/             # Locales and JSON message catalogs
│   │       ├── pages/
│   │       │   ├── Dashboard.tsx, Login.tsx, profile, search, My Todo / My Groups
│   │       │   ├── admin/        # Admin console + workflow editor
│   │       │   ├── alerts/
│   │       │   ├── assets/
│   │       │   ├── catalog/      # Catalog + cart
│   │       │   ├── changes/
│   │       │   ├── cmdb/
│   │       │   ├── ess/          # Employee self-service home + approvals
│   │       │   ├── improvements/
│   │       │   ├── incidents/
│   │       │   ├── knowledge/
│   │       │   ├── major-incidents/
│   │       │   ├── problems/
│   │       │   ├── releases/
│   │       │   ├── reports/
│   │       │   ├── requests/
│   │       │   └── todo/
│   │       └── utils/
│   ├── nova-shared/              # Shared automation contracts for engine + worker
│   │   └── src/
│   │       ├── index.ts
│   │       ├── automation-config.ts
│   │       ├── catalog-links.ts  # Shared catalog link normalization
│   │       ├── automation-builder-defaults.ts
│   │       ├── automation-fixtures.ts
│   │       └── node/             # Node-only helpers (`@nova-suite/shared/node`): safe HTTP, vault, chat webhooks, DB checks
│   └── nova-worker/              # Temporal worker (activities + workflows)
│       └── src/
│           ├── worker.ts
│           ├── config.ts
│           ├── db.ts
│           ├── activities/       # Catalog, datasource, email, incidents, ...
│           └── workflows/        # Fulfillment, sync, notifications, major incidents, ...
├── infra/
│   ├── postgres/
│   │   ├── init.sql              # Schema + seed data
│   │   ├── rls.sql               # Row-Level Security policies
│   │   └── 03-demo-data.sql      # Scenario demo data and MSP tenants
│   └── caddy/
│       └── Caddyfile             # Reverse proxy config
├── docs/
│   ├── screenshots/              # Product screenshots (README + Docker Hub)
│   ├── ARCHITECTURE.md
│   ├── AI_ASSISTANT.md
│   ├── CATALOG_LOCALIZATION.md
│   ├── KNOWLEDGE_LOCALIZATION.md
│   ├── CATALOG_TASK_AUTOMATION.md
│   ├── ENVIRONMENT.md
│   ├── EVENT_MANAGEMENT.md
│   ├── HIGH_AVAILABILITY.md
│   ├── CLOUD.md
│   ├── ITAM_DISCOVERY.md
│   ├── OBSERVABILITY.md
│   ├── OPERATIONS_RUNBOOK.md
│   ├── SLACK_TEAMS.md
│   ├── UPGRADE_STRATEGY.md
│   └── dockerhub/                # Docker Hub product page copy
├── scripts/                      # Backup / maintenance helpers
├── .github/                      # CI workflows
├── docker-compose.yml
├── .env.example
└── package.json
```

## API Overview

All endpoints are prefixed with `/api`. Full interactive documentation is available at `/docs` (Swagger UI).

| Endpoint                            | Method          | Auth              | Description                            |
|-------------------------------------|-----------------|-------------------|----------------------------------------|
| `/api/auth/login`                   | POST            | None              | Start session (cookie holds the session id) + JWT for API clients |
| `/api/auth/logout`                  | POST            | Cookie / Bearer   | Revoke the current session             |
| `/api/auth/sso/authorize`           | GET             | None              | Initiate SSO login via OIDC            |
| `/api/auth/me`                      | GET             | Any               | Current user info                      |
| `/api/auth/users`                   | GET             | Admin / FF / User | List users (for pickers)               |
| `/api/catalog/categories`           | GET             | Any               | List service categories                |
| `/api/catalog/items`                | GET             | Any               | List service items                     |
| `/api/requests`                     | GET/POST        | Any               | List / submit service requests         |
| `/api/requests/:id/approve`         | POST            | Admin / FF        | Approve or reject a request            |
| `/api/incidents`                    | GET             | Any               | List incidents (scoped for non-FF)     |
| `/api/incidents`                    | POST            | Admin / FF        | Create incident (agent)                |
| `/api/incidents/ess`                | POST            | User              | use `POST /api/incidents`              |
| `/api/incidents/:id`                | PATCH           | Varies            | Update (FF: full; caller: limited)     |
| `/api/incidents/:id/journal`        | GET/POST        | Varies            | Activity log entries                   |
| `/api/ai/status`                    | GET             | Any               | AI feature flags (no LLM call)         |
| `/api/ai/conversations`             | POST            | Any               | Start AI chat thread                   |
| `/api/ai/conversations/:id/messages`| POST            | Any               | Send message (SSE when `stream: true`) |
| `/api/ai/conversations/:id/actions/:actionId/confirm` | POST | Any        | Confirm pending AI action (write)      |
| `/api/cmdb/classes`                 | GET             | Any               | List CI classes                        |
| `/api/cmdb/classes`                 | POST            | Admin / CM        | Create CI class                        |
| `/api/cmdb/classes/:id`             | PUT             | Admin / CM        | Update CI class                        |
| `/api/cmdb/classes/:id`             | DELETE          | Admin             | Delete CI class (no CIs on class)      |
| `/api/cmdb/items`                   | GET/POST        | Varies            | List / create configuration items      |
| `/api/cmdb/items/:id`               | GET/PATCH       | Varies            | CI details / update                    |
| `/api/cmdb/items/:id/history`       | GET             | Any               | CI audit trail                         |
| `/api/cmdb/items/:id/impact`        | GET             | Any               | Impact analysis (blast radius)         |
| `/api/cmdb/relationships`           | GET             | Any               | List CI relationships                  |
| `/api/cmdb/relationships`           | POST            | Admin / FF / CM   | Create CI relationship                 |
| `/api/cmdb/relationships/:id`       | DELETE          | Admin / FF / CM   | Remove a relationship                  |
| `/api/admin/users`                  | GET/POST        | Admin             | User management                        |
| `/api/admin/users/:id`              | PATCH/DELETE    | Admin             | Update / delete user                   |
| `/api/admin/roles`                  | GET/POST        | Admin             | Role management                        |
| `/api/admin/departments`            | GET/POST        | Admin             | Department management                  |
| `/api/admin/cost-centers`           | GET/POST        | Admin             | Cost center management                 |
| `/api/admin/assignment-groups`      | GET/POST        | Admin             | Assignment group management            |
| `/api/admin/services`               | GET/POST        | Admin             | Service management                     |
| `/api/admin/processes`              | GET/POST        | Admin             | Process management                     |
| `/api/rota/shifts`                  | GET/POST/PATCH/DELETE | View / manage | On-call shift calendar (CRUD)     |
| `/api/rota/on-call`                 | GET             | View              | Covering shift for a group at a time   |
| `/api/settings/theme`               | GET             | None              | Public theming (e.g. login page)       |
| `/api/settings`                     | GET/PUT         | Admin             | List / bulk-update tenant settings     |
| `/api/settings/providers/:kind`     | GET/PUT         | Admin             | Tenant OIDC, SMTP, or AI provider settings |
| `/api/platform/tenants`             | GET/POST        | Platform admin    | List or provision tenants              |

**Roles:** Admin = full access, Fulfiller (FF) = incident/request management, Configuration Manager (CM) = CMDB editing, User = self-service only, Platform admin = tenant lifecycle at `/admin/tenants`. Practice roles such as `change_manager`, `event_operator`, `event_manager`, `on_call_admin`, and `on_call` gate those queues. The table is a **sample**; use `/docs` for every route (changes, problems, knowledge, major incidents, alerts, assets, improvements, cart, search, …).

## Documentation

- [QUICKSTART.md](QUICKSTART.md) — 5-minute setup guide
- [PROJECT_SUMMARY.md](PROJECT_SUMMARY.md) — Feature summary
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — System design & decisions
- [docs/AI_ASSISTANT.md](docs/AI_ASSISTANT.md) — AI assistant (ESS + Agent personas, providers, API)
- [docs/EVENT_MANAGEMENT.md](docs/EVENT_MANAGEMENT.md) — Alert ingest and definitions
- [docs/SLACK_TEAMS.md](docs/SLACK_TEAMS.md) — Slack and Teams incident threads
- [docs/ITAM_DISCOVERY.md](docs/ITAM_DISCOVERY.md) — Intune and Jamf discovery, contracts, and entitlements
- [docs/HIGH_AVAILABILITY.md](docs/HIGH_AVAILABILITY.md) — HA deployment
- [docs/CLOUD.md](docs/CLOUD.md) — Azure and AWS lift-and-shift and managed services
- [docs/UPGRADE_STRATEGY.md](docs/UPGRADE_STRATEGY.md) — Zero-downtime upgrades
- [docs/CATALOG_TASK_AUTOMATION.md](docs/CATALOG_TASK_AUTOMATION.md) — Catalog task HTTP automation (`automation_config`)
- [docs/CATALOG_LOCALIZATION.md](docs/CATALOG_LOCALIZATION.md) — Catalog category, item, and request-form translations
- [docs/KNOWLEDGE_LOCALIZATION.md](docs/KNOWLEDGE_LOCALIZATION.md) — Knowledge category and article translations
- [docs/LDAP_MFA.md](docs/LDAP_MFA.md) — LDAP / Active Directory sign-in and TOTP MFA
- [docs/INBOUND_EMAIL.md](docs/INBOUND_EMAIL.md) — IMAP, Microsoft Graph, and request-from-email

## Development

```bash
cd packages/nova-engine
npm install
npm run dev          # Watch mode with hot reload
npm run build        # Compile TypeScript
npm test             # Run tests
npm run typecheck    # Type check without emitting
```

```bash
cd packages/nova-web
npm install
npm run dev          # Vite dev server with HMR
npm run build        # Production build
```

## License

**AGPL-3.0** — You must open-source modifications if running as a service. See [LICENSE](LICENSE) for details.
