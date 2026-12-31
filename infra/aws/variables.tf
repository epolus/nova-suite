variable "region" {
  type    = string
  default = "eu-west-1"
}

variable "name" {
  type    = string
  default = "nova-suite"
}

variable "vpc_id" {
  type        = string
  description = "Existing VPC for RDS, Redis, and later ECS tasks."
}

variable "private_subnet_ids" {
  type        = list(string)
  description = "Private subnets for RDS and Redis."
}

variable "db_username" {
  type    = string
  default = "nova_admin"
}

variable "db_password" {
  type      = string
  sensitive = true
}

variable "db_instance_class" {
  type    = string
  default = "db.t4g.medium"
}

variable "redis_node_type" {
  type    = string
  default = "cache.t4g.micro"
}

variable "allowed_cidr_blocks" {
  type        = list(string)
  description = "CIDRs that may reach Postgres and Redis, typically the compute subnets."
}
