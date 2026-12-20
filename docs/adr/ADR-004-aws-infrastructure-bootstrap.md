# ADR-004: AWS Infrastructure Bootstrap — Single EC2 with Docker Compose

**Date:** 2026-12
**Status:** Accepted
**Deciders:** Pawan (Founder / Solo Developer)
**Tags:** infrastructure, aws, ec2, docker, free-tier

---

## Context

Khatavani needs a production-capable hosting environment that:

1. Keeps infrastructure costs low during development and beta (target: $0/month, subject to account-specific offers and usage)
2. Runs all services — NestJS API, Keycloak, PowerSync, Grafana — without manual server management overhead
3. Can be stood up and torn down repeatedly via Infrastructure as Code (AWS CDK)
4. Provides a clear upgrade path when beta shop count grows past the free tier

For accounts eligible for the older AWS Free Tier offer, the EC2 allowance was
**750 instance-hours/month of t2.micro**. Allowances and account eligibility
vary; two instances running concurrently consume the shared account allowance
twice as fast as one.

---

## Decision

**Use a single EC2 t2.micro running Docker Compose**, provisioned with AWS CDK (TypeScript) targeting `ap-south-1` (Mumbai).

All services — NestJS API, Keycloak, PowerSync, and Grafana OSS — run as Docker containers on the same host, orchestrated by Docker Compose v2.

Supporting services are AWS-managed resources sized to minimize cost. Free-tier
eligibility and allowances depend on the account's signup date and current AWS
offer; these settings do not guarantee a $0 bill:

| Resource                | Spec                                                                          | Free tier coverage                                                                                     |
| ----------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| EC2 t2.micro            | Amazon Linux 2023, 8 GB gp3                                                   | Account-dependent compute allowance; public IPv4, EBS, and data transfer can add cost                  |
| RDS PostgreSQL t3.micro | PostgreSQL 16, 20 GB gp2, single-AZ                                           | Account-dependent instance/storage allowance; 14-day prod backups can exceed included backup storage   |
| DynamoDB                | PAY_PER_REQUEST; PITR disabled                                                | Usage-based; no recovery backup is currently configured                                                |
| S3                      | Versioned; IA/Glacier lifecycle; noncurrent versions expire after 30 days     | Usage-based; transitions, requests, current versions, and retained versions can incur charges          |
| CloudWatch Logs         | 30-day retention                                                              | Retention limits duration, not ingestion or storage charges                                            |
| CloudWatch alarms/SNS   | Three alarms and one topic per stage                                          | Alarm and notification allowances vary; no SNS subscription is configured by this stack                |
| SSM Parameter Store     | Standard SecureString for DB password                                         | Standard parameters avoid Secrets Manager's per-secret fee; account limits and offer terms still apply |
| ECR                     | Bootstrap-created repository; keep 3 tagged images and expire untagged images | Lifecycle limits image count, not bytes; storage allowance depends on the account offer                |
| SES                     | Transactional email permission only                                           | Sending is usage-based and can incur charges                                                           |

The `dev` and `prod` stacks each create their own EC2 and RDS instances. The CDK
app deploys one stage per invocation, but that does not prevent both stacks from
being deployed and running concurrently. Compute-hour allowances are shared at
the AWS account level.

---

## Alternatives Considered

### Option A: ECS Fargate (Serverless containers)

**Pros:** No EC2 management; each service scales independently; zero downtime deployments.

**Cons:** Fargate has no free tier. At minimum 0.25 vCPU + 0.5 GB per task, four services would cost approximately $25–40/month immediately. Eliminates the $0 dev target entirely.

**Rejected:** Cost incompatible with free-tier constraint.

### Option B: Two EC2 t2.micro instances (app + DB host)

**Pros:** Database isolation; easier to upgrade DB host independently.

**Cons:** Two continuously running instances consume roughly twice the account-wide instance-hours of one, so they can exceed an eligible 750-hour allowance in about half a month. RDS free tier covers PostgreSQL better than a self-managed instance.

**Rejected:** Free tier math doesn't work. RDS managed PostgreSQL is superior to self-hosted for backup, minor version upgrades, and monitoring.

### Option C: Single EC2 t2.micro with Docker Compose ✅ (Chosen)

**Pros:**

- A single instance uses about 720–744 hours in a 30–31 day month, if the account has the older 750-hour allowance
- Docker Compose resource limits prevent any single container starving others
- Identical dev and prod configuration (same Compose file, different env vars)
- SSM Session Manager administration without opening SSH by default
- Clear upgrade path: swap Compose for ECS/Fargate when load justifies the cost

**Cons:**

- No horizontal scaling on a single host
- A host restart causes ~30–60 seconds downtime (acceptable for beta)
- All services share 1 GB RAM — requires careful resource limit tuning
- Not suitable beyond ~50 concurrent shops without upgrading to t3.small or t3.medium

---

## Consequences

### Positive

- **Low-cost beta footprint** — actual charges depend on account eligibility, usage, region, and retained data
- **Reproducible infrastructure** — `cdk deploy` from zero to running stack in under 10 minutes
- **Least-privilege IAM** — EC2 instance profile scoped to specific resource ARNs (S3 bucket, DynamoDB table, SSM path prefix)
- **No secrets in code** — RDS password is a pre-created SSM SecureString; runtime config is in SSM Parameter Store
- **IMDSv2 enforced** — prevents SSRF-based credential theft from the instance metadata endpoint
- **Encrypted storage** — EBS root volume (gp3), RDS storage, DynamoDB (AWS-managed key), S3 (SSE-S3) all encrypted at rest
- **Restricted SSH** — port 22 stays closed unless a trusted `SSH_CIDR` is explicitly configured
- **DynamoDB recovery trade-off** — PITR is disabled to avoid its usage charge; no alternative table backup is configured

### Negative

- **Vertical scaling only** on the t2.micro until migrated to ECS/Fargate
- **Single point of failure** — no Multi-AZ EC2 (Multi-AZ RDS available but costs extra)
- **Shared RAM** — 1 GB split across NestJS + Keycloak + PowerSync + Grafana; Keycloak alone needs ~400 MB
- **CI deployment note** — the current SSH-based deployment workflow needs a fixed, restricted source CIDR or a later migration to SSM Run Command

### Migration path (post free-tier)

When beta exceeds 50 shops or the free tier expires:

1. Upgrade EC2 to t3.small (~$17/month) for 2 vCPU + 2 GB RAM
2. Enable RDS Multi-AZ (~$30/month) for HA
3. At 200+ shops: migrate to ECS Fargate with per-service task definitions

---

## CDK Stack Structure

```
KhatavaniStack
├── Storage        → DynamoDB (ledger) + S3 (assets)
├── ApiLogGroup    → CloudWatch log group (shared, created before Compute)
├── Ec2Sg          → EC2 security group (shared, created before Database)
├── Database       → RDS PostgreSQL + RDS security group
├── Compute        → EC2 instance + IAM instance profile
└── Observability  → Additional log groups + SNS + CPU/storage alarms
```

Construction order is deliberate: the EC2 security group is created in the stack before `Database` so it can be referenced in the RDS ingress rule without circular dependency. The API log group is created before `Compute` so its ARN is available for the IAM policy statement.

The setup script creates the ECR repository and applies its lifecycle policy.
Before the first stack deployment, create the stage's standard-tier
SecureString at `/khatavani/{stage}/rds/password`; CDK references that parameter
when configuring the RDS master password. Do not commit the parameter value.
The deployment scripts read parameters under the stage path for the application.

---

## References

- AWS Free Tier limits: https://aws.amazon.com/free/
- Docker Compose resource limits: https://docs.docker.com/compose/compose-file/deploy/
- CDK VPC lookup (default VPC, no NAT Gateway): https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_ec2.Vpc.html#static-fromwbrlookupscope-id-options
- IMDSv2: https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/configuring-instance-metadata-service.html
