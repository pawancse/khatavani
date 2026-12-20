# ─────────────────────────────────────────────────────────────────────────────
# Khatavani — GitHub Repository Setup (PowerShell)
# Run this ONCE after creating the GitHub repo and pushing the initial commit.
#
# Prerequisites:
#   1. GitHub CLI installed (winget install --id GitHub.cli)
#   2. Logged in: gh auth login
#   3. Repo created on GitHub (private)
#   4. Remote added and pushed
#
# Usage (from workspace root):
#   .\scripts\github-setup.ps1 -Username YOUR_GITHUB_USERNAME
# ─────────────────────────────────────────────────────────────────────────────

param(
    [Parameter(Mandatory=$true)]
    [string]$Username
)

$ErrorActionPreference = "Continue"
$REPO = "$Username/khatavani"

Write-Host ""
Write-Host "════════════════════════════════════════════════════════" -ForegroundColor Cyan
Write-Host "  Khatavani GitHub Setup" -ForegroundColor Cyan
Write-Host "  Repo: $REPO" -ForegroundColor Cyan
Write-Host "════════════════════════════════════════════════════════" -ForegroundColor Cyan
Write-Host ""

# ─── Verify gh is available ──────────────────────────────────────────────────
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
    Write-Host "ERROR: GitHub CLI (gh) not found." -ForegroundColor Red
    Write-Host "Install it: winget install --id GitHub.cli" -ForegroundColor Yellow
    exit 1
}

# ─── Verify auth ─────────────────────────────────────────────────────────────
Write-Host "Checking GitHub authentication..." -ForegroundColor Gray
gh auth status 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host "Not logged in. Running: gh auth login" -ForegroundColor Yellow
    gh auth login
}

# ─── Create Labels ───────────────────────────────────────────────────────────
Write-Host ""
Write-Host "Creating labels..." -ForegroundColor Cyan

$labels = @(
    @{ name="epic";               color="7057ff"; description="Top-level feature initiative" },
    @{ name="story";              color="0075ca"; description="User-facing feature with spec" },
    @{ name="spike";              color="e4e669"; description="Time-boxed investigation" },
    @{ name="security";           color="e08000"; description="Security issue or hardening" },
    @{ name="needs-review";       color="cfd3d7"; description="Awaiting Reviewer Agent pass" },
    @{ name="in-progress";        color="0e8a16"; description="Actively being worked on" },
    @{ name="blocked";            color="b60205"; description="Blocked on dependency or decision" },
    @{ name="done";               color="006b75"; description="Complete and deployed" },
    @{ name="backend";            color="bfd4f2"; description="Owned by Backend Agent" },
    @{ name="mobile";             color="bfe5bf"; description="Owned by Mobile Agent" },
    @{ name="devops";             color="fef2c0"; description="Owned by DevOps Agent" },
    @{ name="docs";               color="f9d0c4"; description="Owned by Docs Agent" },
    @{ name="ca-review-required"; color="e08000"; description="Needs CA sign-off before merge" },
    @{ name="phase-0";            color="ededed"; description="Phase 0: Foundation & Tooling" },
    @{ name="phase-1";            color="ededed"; description="Phase 1: Core API" },
    @{ name="phase-2";            color="ededed"; description="Phase 2: Mobile App" },
    @{ name="phase-3";            color="ededed"; description="Phase 3: Desktop App" },
    @{ name="phase-4";            color="ededed"; description="Phase 4: Local Commerce" },
    @{ name="phase-5";            color="ededed"; description="Phase 5: Monitoring & Security" },
    @{ name="phase-6";            color="ededed"; description="Phase 6: Beta Launch" }
)

foreach ($label in $labels) {
    Write-Host "  → $($label.name)" -ForegroundColor Gray
    gh label create $label.name `
        --color $label.color `
        --description $label.description `
        --repo $REPO 2>&1 | Out-Null
}
Write-Host "✅ Labels done" -ForegroundColor Green

# ─── Create Milestones ───────────────────────────────────────────────────────
Write-Host ""
Write-Host "Creating milestones..." -ForegroundColor Cyan

$milestones = @(
    @{ title="Phase 0: Foundation & Tooling";  desc="Repo, CI/CD, AWS infra, Docker, Keycloak, Docs setup" },
    @{ title="Phase 1: Core API";              desc="DB schema, Auth, Products, Billing, Khata, GST export" },
    @{ title="Phase 2: Mobile App";            desc="React Native: billing, inventory, khata, onboarding" },
    @{ title="Phase 3: Desktop App";           desc="Angular: CA portal, reports, GST export UI" },
    @{ title="Phase 4: Local Commerce";        desc="Public storefront, order management, OTP pickup" },
    @{ title="Phase 5: Monitoring & Security"; desc="CloudWatch, Grafana, security hardening" },
    @{ title="Phase 6: Beta Launch";           desc="Onboarding toolkit, load testing, go-live" }
)

foreach ($ms in $milestones) {
    Write-Host "  → $($ms.title)" -ForegroundColor Gray
    gh api repos/$REPO/milestones `
        -f title=$($ms.title) `
        -f description=$($ms.desc) `
        2>&1 | Out-Null
}
Write-Host "✅ Milestones done" -ForegroundColor Green

# ─── Create Phase 0 Epic ─────────────────────────────────────────────────────
Write-Host ""
Write-Host "Creating Phase 0 Epic issue..." -ForegroundColor Cyan

$epicBody = @"
## Epic: Phase 0 — Foundation & Tooling Setup

### Business Goal
Everything needed to write the first line of product code is in place: monorepo scaffold, CI/CD pipeline, AWS free-tier infrastructure, Docker stack, Keycloak RBAC, and documentation pipeline.

### Child Stories
- [ ] KHAT-002 — GitHub Repo & Monorepo Scaffold ✅
- [ ] KHAT-003 — CI/CD Pipeline Skeleton
- [ ] KHAT-004 — AWS Infrastructure Bootstrap (CDK)
- [ ] KHAT-005 — Docker Compose Stack on EC2
- [ ] KHAT-006 — Keycloak RBAC Configuration
- [ ] KHAT-007 — Documentation-as-Code (VitePress + OpenAPI)

### Acceptance Criteria
- [ ] Monorepo builds cleanly with ``npm run build``
- [ ] CI pipeline runs on every PR to develop/main
- [ ] AWS free-tier resources provisioned via CDK
- [ ] Docker Compose stack runs on EC2 t2.micro
- [ ] All 7 Keycloak roles configured and realm exported to repo
- [ ] VitePress site published to GitHub Pages

### Phase
Phase 0

### Notes
No cost implications — all services are within AWS free tier limits.
"@

gh issue create `
    --repo $REPO `
    --title "🏔️ [Epic] KHAT-001: Phase 0 Foundation & Tooling Setup" `
    --label "epic,phase-0,devops" `
    --milestone "Phase 0: Foundation & Tooling" `
    --body $epicBody 2>&1 | Out-Null

Write-Host "✅ Epic issue created" -ForegroundColor Green

# ─── Create Phase 0 Story Issues ─────────────────────────────────────────────
Write-Host ""
Write-Host "Creating Phase 0 story issues..." -ForegroundColor Cyan

# KHAT-003
gh issue create --repo $REPO `
    --title "📖 [KHAT-003] CI/CD Pipeline Skeleton (GitHub Actions)" `
    --label "story,phase-0,devops,needs-review" `
    --milestone "Phase 0: Foundation & Tooling" `
    --body "## Story: CI/CD Pipeline Skeleton

**Parent Epic:** #1
**Branch:** ``feature/KHAT-003-ci-cd-pipeline``

### User Story
As a developer, I want every PR to automatically lint, test, and security-scan so that code quality is enforced without manual effort.

### Acceptance Criteria
- [ ] ``ci.yml``: lint + type-check + unit tests + npm audit run on every PR
- [ ] ``docker-build.yml``: image built, Trivy-scanned, pushed to ECR on merge to main
- [ ] ``security-weekly.yml``: OWASP + Semgrep runs every Monday
- [ ] Pipeline fails on any high-severity npm audit finding
- [ ] README CI badge shows green

### Test Requirements
- [ ] Introduce a known vulnerable dependency — verify pipeline fails
- [ ] Verify Trivy SARIF uploads to GitHub Security tab

### Definition of Done
- [ ] All three workflow files passing in GitHub Actions
- [ ] Branch protection rules enforced on main and develop
- [ ] README badge green" 2>&1 | Out-Null
Write-Host "  → KHAT-003 created" -ForegroundColor Gray

# KHAT-004
gh issue create --repo $REPO `
    --title "📖 [KHAT-004] AWS Infrastructure Bootstrap (CDK)" `
    --label "story,phase-0,devops,needs-review" `
    --milestone "Phase 0: Foundation & Tooling" `
    --body "## Story: AWS Infrastructure Bootstrap

**Parent Epic:** #1
**Branch:** ``feature/KHAT-004-aws-cdk-bootstrap``

### User Story
As a developer, I want all AWS infrastructure defined as code so that environments are reproducible and changes are reviewed before deployment.

### Acceptance Criteria
- [ ] CDK stack provisions: EC2 t2.micro, RDS PostgreSQL t3.micro, DynamoDB, S3, CloudWatch log groups
- [ ] All secrets in Parameter Store — none in CDK code
- [ ] ``cdk diff`` runs in CI on infra PRs (preview only, no auto-deploy)
- [ ] ``cdk deploy`` requires manual approval step
- [ ] RDS automated backups enabled (S3, within free tier)

### AWS Services (all free tier)
EC2 t2.micro (750 hrs/month) | RDS t3.micro (750 hrs + 20GB) | DynamoDB (25GB) | S3 (5GB) | CloudWatch (5GB logs)

### Test Requirements
- [ ] ``cdk synth`` produces valid CloudFormation template with no errors
- [ ] ``cdk diff`` shows zero drift on a clean environment" 2>&1 | Out-Null
Write-Host "  → KHAT-004 created" -ForegroundColor Gray

# KHAT-005
gh issue create --repo $REPO `
    --title "📖 [KHAT-005] Docker Compose Stack on EC2" `
    --label "story,phase-0,devops,needs-review" `
    --milestone "Phase 0: Foundation & Tooling" `
    --body "## Story: Docker Compose Stack on EC2

**Parent Epic:** #1
**Branch:** ``feature/KHAT-005-docker-compose-ec2``

### User Story
As a developer, I want all backend services running as Docker containers on a single EC2 t2.micro so the full stack can be deployed and updated with one command.

### Services in Compose Stack
Nginx (reverse proxy + SSL) | NestJS API | Keycloak | PowerSync | Grafana OSS

### Acceptance Criteria
- [ ] All services start with ``docker compose -f docker-compose.prod.yml up -d``
- [ ] Nginx serves HTTPS with valid Let's Encrypt certificate
- [ ] Total memory stays under 900MB (t2.micro has 1GB RAM)
- [ ] GitHub Actions deploys updated stack via SSH on merge to main
- [ ] ``/api/v1/health`` returns 200 after every deploy

### Test Requirements
- [ ] Deploy smoke test passes
- [ ] Memory verified under 900MB with all services running" 2>&1 | Out-Null
Write-Host "  → KHAT-005 created" -ForegroundColor Gray

# KHAT-006
gh issue create --repo $REPO `
    --title "📖 [KHAT-006] Keycloak RBAC Configuration" `
    --label "story,phase-0,devops,backend,needs-review" `
    --milestone "Phase 0: Foundation & Tooling" `
    --body "## Story: Keycloak RBAC Configuration

**Parent Epic:** #1
**Branch:** ``feature/KHAT-006-keycloak-rbac``

### User Story
As a developer, I want all user roles configured in Keycloak and exported as realm JSON so auth is reproducible across environments.

### Roles to Configure
``shopkeeper`` | ``customer`` | ``ca_auditor`` | ``support`` | ``marketing`` | ``sales`` | ``super_admin``

### Acceptance Criteria
- [ ] All 7 roles configured in realm ``khatavani``
- [ ] Client apps: ``khatavani-api``, ``khatavani-mobile``, ``khatavani-desktop``
- [ ] Realm exported to ``infra/keycloak/khatavani-realm.json``
- [ ] JWT tokens contain correct role claims

### Test Requirements
- [ ] Each role JWT validates and contains correct claims
- [ ] Cross-role endpoint access returns 403" 2>&1 | Out-Null
Write-Host "  → KHAT-006 created" -ForegroundColor Gray

# KHAT-007
gh issue create --repo $REPO `
    --title "📖 [KHAT-007] Documentation-as-Code (VitePress + OpenAPI)" `
    --label "story,phase-0,docs,needs-review" `
    --milestone "Phase 0: Foundation & Tooling" `
    --body "## Story: Documentation-as-Code Setup

**Parent Epic:** #1
**Branch:** ``feature/KHAT-007-vitepress-openapi``

### User Story
As a developer, I want API docs and architecture docs auto-published so they are always in sync with the code.

### Acceptance Criteria
- [ ] VitePress scaffolded in ``apps/docs/`` with no legacy framework dependencies
- [ ] GitHub Actions publishes to GitHub Pages on merge to main
- [ ] NestJS API reference (RapiDoc) at ``/api/docs`` in development
- [ ] OpenAPI JSON exported and linked from the VitePress site
- [ ] ADR index page lists all ADRs
- [ ] CI enforces ``@ApiOperation`` on all new controller methods

### Test Requirements
- [ ] CI step fails when a controller method lacks ``@ApiOperation``
- [ ] VitePress build passes with no broken links" 2>&1 | Out-Null
Write-Host "  → KHAT-007 created" -ForegroundColor Gray

Write-Host ""
Write-Host "✅ All story issues created" -ForegroundColor Green

# ─── Summary ─────────────────────────────────────────────────────────────────
Write-Host ""
Write-Host "════════════════════════════════════════════════════════" -ForegroundColor Green
Write-Host "✅ GitHub setup complete!" -ForegroundColor Green
Write-Host "════════════════════════════════════════════════════════" -ForegroundColor Green
Write-Host ""
Write-Host "View your repo:  https://github.com/$REPO" -ForegroundColor Cyan
Write-Host "View issues:     https://github.com/$REPO/issues" -ForegroundColor Cyan
Write-Host "View milestones: https://github.com/$REPO/milestones" -ForegroundColor Cyan
Write-Host ""
Write-Host "─── Manual steps required in GitHub Settings ───────────" -ForegroundColor Yellow
Write-Host ""
Write-Host "1. BRANCH PROTECTION — main branch:" -ForegroundColor White
Write-Host "   Settings → Branches → Add branch protection rule" -ForegroundColor Gray
Write-Host "   Branch name pattern: main" -ForegroundColor Gray
Write-Host "   ✅ Require a pull request before merging" -ForegroundColor Gray
Write-Host "   ✅ Require status checks: 'Lint & Type Check', 'Unit Tests'" -ForegroundColor Gray
Write-Host "   ✅ Do not allow bypassing the above settings" -ForegroundColor Gray
Write-Host ""
Write-Host "2. BRANCH PROTECTION — develop branch:" -ForegroundColor White
Write-Host "   Same as above, branch name pattern: develop" -ForegroundColor Gray
Write-Host ""
Write-Host "3. GITHUB ACTIONS SECRETS (Settings → Secrets → Actions):" -ForegroundColor White
Write-Host "   AWS_ACCESS_KEY_ID      — IAM user key for ECR push" -ForegroundColor Gray
Write-Host "   AWS_SECRET_ACCESS_KEY  — IAM user secret" -ForegroundColor Gray
Write-Host "   EC2_HOST               — EC2 public IP (after Task 4)" -ForegroundColor Gray
Write-Host "   EC2_SSH_KEY            — EC2 private key PEM content (after Task 4)" -ForegroundColor Gray
Write-Host "   SEMGREP_APP_TOKEN      — From semgrep.dev (free account)" -ForegroundColor Gray
Write-Host ""
Write-Host "4. GITHUB PROJECT BOARD:" -ForegroundColor White
Write-Host "   Projects → New Project → Board view" -ForegroundColor Gray
Write-Host "   Columns: Backlog | In Progress | Needs Review | Done" -ForegroundColor Gray
Write-Host "════════════════════════════════════════════════════════" -ForegroundColor Green
