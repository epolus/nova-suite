# ITAM discovery (Intune and Jamf)

Nova includes first-party discovery connectors under
`packages/nova-shared/src/node/discovery/`. Manual runs execute in the API
engine. Scheduled runs execute on the Temporal worker.

## Intune

- **Admin API:** `POST /api/datasources/discovery/intune/sync`
  - Body (optional): `azure_tenant_id`, `client_id`, `client_secret`,
    `credential_slug`, `class_name` (default `laptop`), `create_assets`,
    `full_sync`, `dry_run`
  - Env fallbacks: `INTUNE_TENANT_ID`, `INTUNE_CLIENT_ID`, `INTUNE_CLIENT_SECRET`
- **Data source:** create a source with `source_type: intune`, then
  `POST /api/datasources/:id/run` for a manual sync.
  Enable a cron schedule to run the same connector on the worker.
  Set `import_mode` to `full_sync` when missing devices should be retired.
  Store the app secret in `credential_slug` so scheduled runs can decrypt it.

Missing credentials (or `dry_run: true`) returns mock devices without calling Graph.

## Jamf Pro

- **Admin API:** `POST /api/datasources/discovery/jamf/sync`
  - Body (optional): `jamf_url` (or `url`), `username`, `password`,
    `client_id`, `client_secret`, `credential_slug`, `class_name`,
    `create_assets`, `full_sync`, `dry_run`
  - Env fallbacks: `JAMF_URL`, `JAMF_USERNAME`, `JAMF_PASSWORD`,
    `JAMF_CLIENT_ID`, `JAMF_CLIENT_SECRET`
- **Data source:** create a source with `source_type: jamf`. Jamf hosts
  must be reachable from the engine for manual runs and from the worker
  for scheduled runs. Internal hosts belong on
  `NOVA_PRIVATE_HOST_ALLOWLIST` for both processes.
- Auth: username/password (`POST /api/v1/auth/token`) or API client
  credentials (`POST /api/oauth/token`). Inventory uses
  `GET /api/v1/computers-inventory`.
- Enable a cron schedule to run the connector on the worker.
  Store the password or client secret in `credential_slug` so scheduled
  runs can decrypt it.

Missing URL/credentials (or `dry_run: true`) returns mock devices.

## Full sync (retire missing)

When `full_sync` is true on the API call, or the data source uses
`import_mode: full_sync`, Nova retires connector-sourced configuration items
and assets whose `external_id_1` is missing from the feed.

- An **empty** feed never retires.
- A feed that returned upsert errors does not retire.
- Status becomes `retired` (and the CI is marked inactive).
- Retire is scoped by CI `attributes.source` (`intune` or `jamf`).

Without full sync, missing devices stay as they are; only devices present in
the feed are upserted.

## Contracts, entitlements, and asset import

Schema `v00.01.70` adds suppliers, supplier contracts, software products,
entitlements, and seat assignments. Agents manage them at `/contracts` and
`/licenses`. Assets can link to a contract.

Spreadsheet and data-source import accept entity type `assets` (upsert by
`asset_tag` by default). Generic CSV / JSON / REST / SFTP import remains the
fallback for inventory systems without a first-party connector.

## Fallback

Map device ids to CMDB `external_id_1` / asset `external_id_1` and use upsert
when a source has no first-party connector.
