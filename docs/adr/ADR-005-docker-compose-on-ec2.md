# ADR-005: Shared EC2 t2.micro with Sequential Docker Compose Stages

> Historical design: the shared-host deployment is disabled. Dev and prod
> deployment are placeholders; the isolated sandbox uses a separate bundle.

**Date:** 2024-12
**Status:** Accepted
**Deciders:** Pawan (Founder / Solo Developer)
**Tags:** infrastructure, docker, deployment, devops

---

## Context

Khatavani must run at zero (or near-zero) infrastructure cost during development and the 0–10 shop beta. AWS Free Tier provides 750 hours/month of a t2.micro EC2 instance. The application requires six runtime services: a NestJS API, Keycloak (OIDC/auth), PowerSync (offline sync), Nginx (reverse proxy + SSL), Grafana (metrics), and a Certbot sidecar for SSL renewal.

The key constraints are:

- **1 vCPU, ~1 GB usable RAM** on t2.micro
- **$0 target** until the beta proves product-market fit
- **Solo developer** — operational simplicity is a first-class requirement
- **Same Docker images** must be promotable to a larger environment without code changes

---

## Decision

Run the runtime services on the existing **single EC2 t2.micro instance using Docker Compose**, with explicit CPU and memory limits per service. The `dev` and `prod` runtime configurations share the host but are deployed **one at a time**. The host cannot safely run both full stacks concurrently.

The local developer stack in `infra/docker/docker-compose.dev.yml` is not the EC2 sandbox stack: it includes PostgreSQL and LocalStack and has no memory limits. EC2 stage deployments use the constrained runtime Compose file with stage-specific SSM configuration and persistent volumes.

The manual GitHub Actions deployment uploads the runtime Compose file, Nginx template, and deployment script to the existing host, then deploys the selected stage. It does not run CDK or create an EC2 instance.

Stage runtime variables are read only from `/khatavani/{stage}/runtime/{ENV_NAME}` in SSM Parameter Store. This keeps database bootstrap and deploy metadata parameters out of the containers' environment.

### Resource budget

| Service        | Memory limit | CPU limit | Notes                                                             |
| -------------- | ------------ | --------- | ----------------------------------------------------------------- |
| `api` (NestJS) | 256m         | 0.50      | Node.js; memory is generous but needed for Prisma + libs          |
| `keycloak`     | 320m         | 0.50      | JVM heap capped at 192m via `JAVA_OPTS_APPEND`; MetaspaceSize 64m |
| `powersync`    | 128m         | 0.25      | Lightweight Go/Rust service                                       |
| `nginx`        | 32m          | 0.10      | Minimal; purely I/O-bound                                         |
| `grafana`      | 128m         | 0.25      | OSS; acceptable at this read-only load                            |
| `certbot`      | 64m          | 0.10      | Run-once sidecar; exits after cert renewal                        |
| **Total**      | **928m**     | **1.70**  | Tight fit — Keycloak JVM tuning is mandatory                      |

The total of 928 MB against ~900–950 MB usable RAM is tight. Keycloak's JVM heap **must** be constrained via `JAVA_OPTS_APPEND`; without this the JVM defaults to 25% of system RAM (~256 MB heap + overhead), which would cause OOM kills. The configuration in `docker-compose.prod.yml` sets `-Xmx192m -XX:MaxMetaspaceSize=96m -XX:+UseG1GC`.

If memory pressure becomes a problem before the ECS migration, the first mitigation is reducing `grafana` to 64m (Grafana OSS runs acceptably at that limit when dashboards are simple).

---

## Alternatives Considered

### ECS Fargate

**Rejected.** Fargate has no free tier. The minimum viable task (256 CPU / 512 MB) for a single service costs ~$10–12/month, and six services would cost ~$30–40/month before data transfer. This is unacceptable for a $0 development phase.

### ECS on EC2

**Rejected.** ECS adds an agent, a cluster control plane, task definitions, and IAM task roles — meaningful operational overhead compared to Docker Compose. The benefit (automated scheduling, rolling deployments via ECS service) is not justified at one-instance scale. Docker Compose with `--no-deps --pull never` rolling restarts provides equivalent functionality.

### Kubernetes (K3s or EKS)

**Rejected.** Kubernetes on a t2.micro is not viable — the control plane alone consumes 300–500 MB. EKS costs ~$72/month for the managed control plane. K3s would fit but adds complexity (CRDs, kubeconfig, networking) with no benefit over Docker Compose at this scale.

---

## Consequences

**Positive:**

- Zero additional infrastructure cost during development; free tier covers the EC2 instance entirely
- Operations are simple: `docker compose up -d`, `docker compose logs`, `docker compose restart api` — no orchestrator to learn
- Secrets are populated from AWS SSM Parameter Store by `scripts/deploy.sh` at deploy time; no secrets ever touch the repo or Docker images
- Rolling deploys are fast: only the `api` service is restarted per deploy; other services stay up
- Access to the instance is via SSM Session Manager (no open SSH port needed in the security group)
- Clear upgrade path: when the beta exceeds ~50 shops, the same Docker images promote to ECS Fargate with no application changes — only the deployment target changes

**Negative:**

- No automatic recovery if the EC2 instance itself fails (single point of failure); acceptable for a beta with fewer than 10 shops
- Keycloak JVM tuning requires care; a misconfiguration leads to OOM kills on a 1 GB host
- Rolling deploys restart one service at a time; a full stack restart causes ~90s downtime (Keycloak start_period) — acceptable for beta
- Switching between `dev` and `prod` replaces the active Compose services and causes downtime; each stage has separate Keycloak, PowerSync, and Grafana volumes. Production keeps the existing default volume names.
- DNS hostnames can be routed through Nginx on ports 80/443; a separate public application port is not required. Only the hostname for the currently active stage will serve the application.
- Scaling beyond the free tier requires migrating to ECS or adding a second instance behind ALB, neither of which is trivial

---

## Upgrade Path

At ~50 shops (or whenever the EC2 free tier expires):

1. Push all six Docker images to ECR (already done for `api`)
2. Create ECS Fargate task definitions mirroring the Compose service definitions (CPU/memory limits map 1:1)
3. Add an Application Load Balancer to replace Nginx (or keep Nginx as a task)
4. Point Route 53 at the ALB
5. Migrate RDS to Multi-AZ if uptime SLA requires it

No application code changes are needed for this migration.
