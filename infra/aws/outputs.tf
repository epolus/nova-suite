output "postgres_endpoint" {
  value = aws_db_instance.nova.address
}

output "redis_endpoint" {
  value = aws_elasticache_cluster.nova.cache_nodes[0].address
}

output "uploads_bucket" {
  value = aws_s3_bucket.uploads.bucket
}

output "task_role_arn" {
  value = aws_iam_role.task.arn
}

output "app_secret_arn" {
  value = aws_secretsmanager_secret.app.arn
}
