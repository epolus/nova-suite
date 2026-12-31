# Azure starter

Bicep for Flexible Server 18, Redis, Blob Storage, and Key Vault, plus Container Apps for engine, worker, and web.

```bash
az deployment group create \
  --resource-group nova \
  --template-file infra/azure/main.bicep \
  --parameters infra/azure/main.parameters.example.json
```

Then deploy `container-apps.bicep` with the Flexible Server FQDN, Redis host, storage account, and an existing Container Apps environment.

Before the first engine start:

1. Allow-list Postgres extensions and set `shared_preload_libraries` (the Bicep template does this).
2. Run `scripts/bootstrap_managed_postgres.sh`.
3. Run `nova-migrate` as a Container Apps job.
4. Inject Key Vault secrets, including JWT PEMs. Assign the engine and worker identities Blob Data Contributor and Key Vault Secrets User.
5. Put Application Gateway or Front Door in front of web and `/api`, probing `/readyz`. Raise the idle timeout for AI SSE.

This is a starting template. Restrict Flexible Server networking and keep Temporal UI private.
