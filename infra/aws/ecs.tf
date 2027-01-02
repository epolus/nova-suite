# Fargate services for engine, worker, web, and one-shot migrate.
# Fill image tags and secret ARNs after the data plane exists.

variable "nova_tag" {
  type    = string
  default = "0.1.9"
}

variable "nova_image" {
  type    = string
  default = "epolus/nova-suite"
}

variable "ecs_subnet_ids" {
  type    = list(string)
  default = []
}

resource "aws_ecs_cluster" "nova" {
  name = var.name
}

resource "aws_cloudwatch_log_group" "nova" {
  name              = "/ecs/${var.name}"
  retention_in_days = 30
}

resource "aws_iam_role" "execution" {
  name = "${var.name}-execution"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action    = "sts:AssumeRole"
      Effect    = "Allow"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

locals {
  engine_image = "${var.nova_image}:engine-${var.nova_tag}"
  worker_image = "${var.nova_image}:worker-${var.nova_tag}"
  web_image    = "${var.nova_image}:web-${var.nova_tag}"
}

resource "aws_ecs_task_definition" "migrate" {
  family                   = "${var.name}-migrate"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "512"
  memory                   = "1024"
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  container_definitions = jsonencode([{
    name      = "nova-migrate"
    image     = local.engine_image
    essential = true
    command   = ["node", "packages/nova-engine/dist/migrate.js"]
    environment = [
      { name = "POSTGRES_HOST", value = aws_db_instance.nova.address },
      { name = "POSTGRES_DB", value = "nova" },
      { name = "POSTGRES_USER", value = var.db_username },
      { name = "POSTGRES_SSLMODE", value = "require" },
    ]
    secrets = [
      { name = "POSTGRES_PASSWORD", valueFrom = "${aws_secretsmanager_secret.app.arn}:POSTGRES_PASSWORD::" },
    ]
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.nova.name
        awslogs-region        = var.region
        awslogs-stream-prefix = "migrate"
      }
    }
  }])
}

resource "aws_ecs_task_definition" "engine" {
  family                   = "${var.name}-engine"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "1024"
  memory                   = "2048"
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  container_definitions = jsonencode([{
    name         = "nova-engine"
    image        = local.engine_image
    essential    = true
    portMappings = [{ containerPort = 4000, protocol = "tcp" }]
    environment = [
      { name = "POSTGRES_HOST", value = aws_db_instance.nova.address },
      { name = "POSTGRES_DB", value = "nova" },
      { name = "POSTGRES_APP_USER", value = "nova_runtime" },
      { name = "POSTGRES_SSLMODE", value = "require" },
      { name = "DB_SCHEMA_VERSION", value = "v00.01.68" },
      { name = "REDIS_ENABLED", value = "true" },
      { name = "REDIS_URL", value = "redis://${aws_elasticache_cluster.nova.cache_nodes[0].address}:6379" },
      { name = "S3_BUCKET", value = aws_s3_bucket.uploads.bucket },
      { name = "S3_REGION", value = var.region },
      { name = "TRUST_PROXY", value = "1" },
      { name = "NODE_ENV", value = "production" },
    ]
    healthCheck = {
      command     = ["CMD-SHELL", "wget -q --spider http://localhost:4000/readyz || exit 1"]
      interval    = 30
      timeout     = 5
      retries     = 3
      startPeriod = 20
    }
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.nova.name
        awslogs-region        = var.region
        awslogs-stream-prefix = "engine"
      }
    }
  }])
}

resource "aws_ecs_task_definition" "worker" {
  family                   = "${var.name}-worker"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "1024"
  memory                   = "2048"
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  container_definitions = jsonencode([{
    name      = "nova-worker"
    image     = local.worker_image
    essential = true
    environment = [
      { name = "POSTGRES_HOST", value = aws_db_instance.nova.address },
      { name = "POSTGRES_DB", value = "nova" },
      { name = "POSTGRES_APP_USER", value = "nova_runtime" },
      { name = "POSTGRES_SSLMODE", value = "require" },
      { name = "DB_SCHEMA_VERSION", value = "v00.01.68" },
      { name = "S3_BUCKET", value = aws_s3_bucket.uploads.bucket },
      { name = "S3_REGION", value = var.region },
      { name = "NOVA_ENGINE_URL", value = "http://nova-engine:4000" },
      { name = "NODE_ENV", value = "production" },
    ]
    stopTimeout = 40
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.nova.name
        awslogs-region        = var.region
        awslogs-stream-prefix = "worker"
      }
    }
  }])
}

resource "aws_ecs_task_definition" "web" {
  family                   = "${var.name}-web"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "256"
  memory                   = "512"
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  container_definitions = jsonencode([{
    name         = "nova-web"
    image        = local.web_image
    essential    = true
    portMappings = [{ containerPort = 3000, protocol = "tcp" }]
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.nova.name
        awslogs-region        = var.region
        awslogs-stream-prefix = "web"
      }
    }
  }])
}
