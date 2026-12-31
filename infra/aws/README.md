# AWS starter

Terraform for the managed data plane (RDS PostgreSQL 18, ElastiCache, S3, Secrets Manager, task role) plus Fargate task definitions.

```bash
cd infra/aws
terraform init
terraform plan \
  -var vpc_id=vpc-... \
  -var 'private_subnet_ids=["subnet-..."]' \
  -var 'allowed_cidr_blocks=["10.0.0.0/16"]' \
  -var db_password=...
```

After apply:

1. Put runtime secrets in Secrets Manager (`POSTGRES_PASSWORD`, `POSTGRES_APP_PASSWORD`, JWT PEMs, `CREDENTIALS_MASTER_KEY`, `CATALOG_AUTOMATION_SHARED_KEY`).
2. Run `scripts/bootstrap_managed_postgres.sh` against `postgres_endpoint`.
3. Run the `nova-migrate` task once.
4. Create ECS services, an ALB that probes `/readyz`, and Temporal (self-hosted or Cloud).

This is a starting template. Add private networking, TLS certificates, and Temporal before production traffic.
