# Nova Suite — Project Summary

## Vision

Nova Suite is a production-ready, open-source ITSM Suite for internal IT, managed service providers, and small enterprises. Schema version is `v00.01.72`.

## Implemented Modules

- **Service Catalog & Requests**: Dynamic request forms, approval and fulfillment workflows, request task queues, automation builder, and cart/checkout flows.
- **Incident Management**: Full lifecycle, assignment and group routing, response and resolution SLA clocks with pause/resume, journal and work notes, known-error suggestions, bulk actions, and dashboard insights.
- **Major Incident Management**: Promote and accept, war room with commander, comms lead, scribe, and resolver roles, process progress, stakeholder cadence, and postmortem action items that can open a problem, a change, or an improvement.
- **Change Enablement**: Standard, normal, and emergency changes, risk questionnaire, CAB, schedule and dependency conflict checks with an emergency override, blackout windows, and a structured post-implementation review. Closing a standard change updates that template’s success rate from closed outcomes.
- **Problem Management**: Problem records, linked incidents, a daily recurrence scan, known-error control (symptoms and workaround to enter, permanent fix or a linked change to close), and task tracking.
- **Knowledge Management**: Article authoring, versioning, review, and publishing, approval workflows, ratings, suggestions, and markdown with attachments.
- **CMDB**: CI classes, relationship mapping, impact traversal, relationship graph, audit history, and Microsoft Intune and Jamf discovery. A full sync retires connector devices missing from a non-empty feed. Discovery data sources can run on a cron schedule.
- **ITAM**: Asset register and assignments, supplier contracts, software entitlements and seats, and spreadsheet/data-source asset import.
- **IT Asset Management**: Asset records linked to configuration items, lifecycle through received, in stock, in use, maintenance, retired, and disposed, plus purchase cost, warranty, contract reference, depreciation, and assign/return history.
- **On-call rota**: Assignment-group shift calendar (`rota_shifts`); alert-created incidents assign to the user covering `now()` when a shift exists. Roles: `on_call_admin` (manage), `on_call` (view / be scheduled).
- **Continual Improvement**: A register of improvements created by hand, from a postmortem action item, from an unsuccessful change, or from a problem’s permanent fix, with an activity journal of comments, work notes, and status or owner changes.
- **Service Level Management**: SLA definitions, business calendars, warning and breach actions on a bound definition, an attainment report with pause-adjusted MTTR, and OLA targets on assignment groups that start a handoff clock on the incident.
- **Reports**: Saved reports over incidents, changes, requests, problems, CMDB, and assets, with CSV/PDF download and optional scheduled runs.
- **Notifications**: In-app, email, and Slack and Teams messages that stay on the incident thread. A reply that names the incident, or that arrives on a known thread, is added to the journal. Status changes are posted back. Slack learns the thread id when a bot token is set; Teams follow-ups are another card on the same webhook. Setup is in `docs/SLACK_TEAMS.md`.
- **Event management**: Alertmanager and generic events roll up into alert episodes. A definition opens an incident or starts an `alert.firing` notification. When opening an incident, Nova Suite sets `assigned_to` from the covering on-call shift for that group if one exists. A planned change on the CI suppresses that action. A cleared alert resolves the incident only when nobody has worked it. `event_operator` works the queue. `event_manager` owns the definitions. Setup is in `docs/EVENT_MANAGEMENT.md`.
- **AI Assist**: Optional agent and employee copilots, plus create-time triage suggestions. Priority auto-apply stays off unless enabled.
- **Admin Platform**: Users, roles, groups, departments, cost centers, locations, companies, services, branding, workflows, credentials, config packages, and data-source imports.
- **MSP tenancy**: Tenant resolution by subdomain, host, or slug, with the primary tenant as the fallback. Platform administrators provision, suspend, offboard, export, and switch tenants from `/admin/tenants`.
- **Directory and MFA**: LDAP / Active Directory bind sign-in with optional user sync, plus TOTP authenticator codes and recovery codes.

## Core Modules

### 1. User Portal (Self-Service)
- Browse a service catalog organized by categories
- Submit requests with dynamic forms (JSON schema-based)
- Automatic routing through approval workflows
- Track request status in real time
- Optional AI assistant for catalog search, knowledge lookup, and draft incidents

### 2. Fulfiller Backend (IT Staff)
- Incident lifecycle: new → assigned → in progress → pending → resolved → closed
- Priority from the impact × urgency matrix
- Response and resolution SLA clocks, pause and resume, and breach detection
- Assignment and routing to individuals or groups, including on-call coverage for alert-created incidents
- Activity journal with customer-visible notes and internal work notes
- Known errors suggested from the same CI or service

### 3. Configuration Management Database (CMDB)
- Define infrastructure types through extensible CI classes
- Map relationships (depends_on, runs_on, connected_to, and others)
- Recursive impact analysis for the blast radius of a change
- Audit trail for compliance and change tracking
- Custom attributes via JSON
- Intune and Jamf discovery into configuration items and assets, with retire-missing on full sync and scheduled worker runs
- Supplier contracts and software entitlements with seat assignment

### 4. IT Asset Management
- Hardware, software, license, and consumable records
- Lifecycle from ordered and received through disposal
- Purchase, warranty, contract reference, and linked supplier contract on the asset form, using the user’s date format
- Spreadsheet and data-source import of assets by asset tag
- Assign to a user and return, with assignment history on the asset
- Optional link to a configuration item

## Architecture Highlights

- **Multi-Tenant**: PostgreSQL Row-Level Security isolates tenant data. Login uses the tenant matched by host or slug, then `NOVA_PRIMARY_TENANT_ID`.
- **No ORM**: Direct SQL, compatible with RLS
- **Stateless Auth**: JWT, with optional OpenID Connect
- **Validation First**: Zod schemas on API input
- **Workflows**: Temporal for fulfillment, escalation, notifications, major incidents, and the problem recurrence scan
- **Structured Logging**: Pino

## Security

- Row-Level Security for tenant isolation
- Parameterized queries
- bcrypt password hashing
- JWT expiration
- Zod input validation
- Helmet security headers
- CORS configuration

## What's Next

- Release environments
