#!/bin/bash
# ─────────────────────────────────────────────────────────────────────────────
# Khatavani — GitHub Repository Setup Script
# Run this ONCE after creating the GitHub repo and pushing the initial commit.
#
# Prerequisites:
#   1. GitHub CLI installed: https://cli.github.com
#   2. Logged in: gh auth login
#   3. Repo already created on GitHub (public or private)
#   4. Remote added: git remote add origin https://github.com/YOUR_USERNAME/khatavani.git
#
# Usage:
#   chmod +x scripts/github-setup.sh
#   ./scripts/github-setup.sh YOUR_GITHUB_USERNAME
# ─────────────────────────────────────────────────────────────────────────────

set -e

REPO="${1}/khatavani"
if [ -z "$1" ]; then
  echo "Usage: ./scripts/github-setup.sh YOUR_GITHUB_USERNAME"
  exit 1
fi

echo "Setting up GitHub repo: $REPO"

# ─── Create Labels ────────────────────────────────────────────────────────────
echo "Creating labels..."

gh label create "epic"              --color "7057ff" --description "Top-level feature initiative"           --repo "$REPO" 2>/dev/null || true
gh label create "story"             --color "0075ca" --description "User-facing feature with spec"          --repo "$REPO" 2>/dev/null || true
gh label create "spike"             --color "e4e669" --description "Time-boxed investigation"               --repo "$REPO" 2>/dev/null || true
gh label create "security"          --color "e08000" --description "Security issue or hardening"            --repo "$REPO" 2>/dev/null || true
gh label create "needs-review"      --color "cfd3d7" --description "Awaiting Reviewer Agent pass"           --repo "$REPO" 2>/dev/null || true
gh label create "in-progress"       --color "0e8a16" --description "Actively being worked on"               --repo "$REPO" 2>/dev/null || true
gh label create "blocked"           --color "b60205" --description "Blocked on dependency or decision"      --repo "$REPO" 2>/dev/null || true
gh label create "done"              --color "006b75" --description "Complete and deployed"                   --repo "$REPO" 2>/dev/null || true
gh label create "backend"           --color "bfd4f2" --description "Owned by Backend Agent"                 --repo "$REPO" 2>/dev/null || true
gh label create "mobile"            --color "bfe5bf" --description "Owned by Mobile Agent"                  --repo "$REPO" 2>/dev/null || true
gh label create "devops"            --color "fef2c0" --description "Owned by DevOps Agent"                  --repo "$REPO" 2>/dev/null || true
gh label create "docs"              --color "f9d0c4" --description "Owned by Docs Agent"                    --repo "$REPO" 2>/dev/null || true
gh label create "ca-review-required" --color "e08000" --description "Needs CA sign-off before merge"       --repo "$REPO" 2>/dev/null || true
gh label create "phase-0"           --color "ededed" --description "Phase 0: Foundation & Tooling"          --repo "$REPO" 2>/dev/null || true
gh label create "phase-1"           --color "ededed" --description "Phase 1: Core API"                      --repo "$REPO" 2>/dev/null || true
gh label create "phase-2"           --color "ededed" --description "Phase 2: Mobile App"                    --repo "$REPO" 2>/dev/null || true
gh label create "phase-3"           --color "ededed" --description "Phase 3: Desktop App"                   --repo "$REPO" 2>/dev/null || true
gh label create "phase-4"           --color "ededed" --description "Phase 4: Local Commerce"                --repo "$REPO" 2>/dev/null || true
gh label create "phase-5"           --color "ededed" --description "Phase 5: Monitoring & Security"         --repo "$REPO" 2>/dev/null || true
gh label create "phase-6"           --color "ededed" --description "Phase 6: Beta Launch"                   --repo "$REPO" 2>/dev/null || true

echo "✅ Labels created"

# ─── Create Milestones ────────────────────────────────────────────────────────
echo "Creating milestones..."

gh api repos/$REPO/milestones -f title="Phase 0: Foundation & Tooling"    -f description="Repo, CI/CD, AWS infra, Docker, Keycloak, Docs setup"              2>/dev/null || true
gh api repos/$REPO/milestones -f title="Phase 1: Core API"                -f description="DB schema, Auth, Products, Billing, Khata, GST export"              2>/dev/null || true
gh api repos/$REPO/milestones -f title="Phase 2: Mobile App"              -f description="React Native app: billing, inventory, khata, onboarding"            2>/dev/null || true
gh api repos/$REPO/milestones -f title="Phase 3: Desktop App"             -f description="Angular app: CA portal, reports, GST export UI"                     2>/dev/null || true
gh api repos/$REPO/milestones -f title="Phase 4: Local Commerce"          -f description="Public storefront, order management, OTP pickup"                    2>/dev/null || true
gh api repos/$REPO/milestones -f title="Phase 5: Monitoring & Security"   -f description="CloudWatch, Grafana, security hardening"                            2>/dev/null || true
gh api repos/$REPO/milestones -f title="Phase 6: Beta Launch"             -f description="Onboarding toolkit, load testing, go-live"                          2>/dev/null || true

echo "✅ Milestones created"

# ─── Create Phase 0 Epic Issue ───────────────────────────────────────────────
echo "Creating Phase 0 Epic issue..."

gh issue create \
  --repo "$REPO" \
  --title "🏔️ [Epic] Phase 0: Foundation & Tooling Setup" \
  --label "epic,phase-0,devops" \
  --milestone "Phase 0: Foundation & Tooling" \
  --body "## Epic: Phase 0 — Foundation & Tooling Setup

### Business Goal
Everything needed to write the first line of product code is in place: monorepo scaffold, CI/CD pipeline, AWS free-tier infrastructure, Docker stack, Keycloak RBAC, and documentation pipeline.

### Child Stories
- [ ] #2 — GitHub Repo & Monorepo Scaffold ✅
- [ ] #3 — CI/CD Pipeline Skeleton (GitHub Actions)
- [ ] #4 — AWS Infrastructure Bootstrap (CDK)
- [ ] #5 — Docker Compose Stack on EC2
- [ ] #6 — Keycloak RBAC Configuration
- [ ] #7 — Documentation-as-Code (VitePress + OpenAPI)

### Acceptance Criteria
- [ ] Monorepo builds cleanly with \`npm run build\`
- [ ] CI pipeline runs on every PR to develop/main
- [ ] AWS free-tier resources provisioned via CDK
- [ ] Docker Compose stack runs on EC2 t2.micro
- [ ] All 7 Keycloak roles configured and realm exported to repo
- [ ] VitePress site published to GitHub Pages

### Phase
Phase 0

### Notes
This epic has no cost implications — all services are within AWS free tier limits." 2>/dev/null || true

echo "✅ Phase 0 Epic issue created"

# ─── Create Phase 0 Story Issues ────────────────────────────────────────────
echo "Creating Phase 0 story issues..."

gh issue create \
  --repo "$REPO" \
  --title "📖 [KHAT-003] CI/CD Pipeline Skeleton (GitHub Actions)" \
  --label "story,phase-0,devops" \
  --milestone "Phase 0: Foundation & Tooling" \
  --body "## Story: CI/CD Pipeline Skeleton

**Parent Epic:** #1
**Branch:** \`feature/KHAT-003-ci-cd-pipeline\`

### User Story
As a developer, I want every PR to automatically lint, test, and security-scan so that code quality is enforced without manual effort.

### Acceptance Criteria
- [ ] \`ci.yml\`: lint + type-check + unit tests + npm audit run on every PR to develop/main
- [ ] \`docker-build.yml\`: Docker image built, Trivy-scanned, and pushed to ECR on merge to main
- [ ] \`security-weekly.yml\`: OWASP dependency check + Semgrep runs every Monday
- [ ] Pipeline fails on any high-severity npm audit finding
- [ ] Build artifacts uploaded as GitHub Actions artifacts

### Test Requirements
- [ ] Deliberately introduce a known vulnerable dependency, verify pipeline fails
- [ ] Verify Trivy scan uploads SARIF to GitHub Security tab

### Definition of Done
- [ ] All three workflow files passing
- [ ] Branch protection rules set: main and develop require CI pass before merge
- [ ] README CI badge showing green" 2>/dev/null || true

gh issue create \
  --repo "$REPO" \
  --title "📖 [KHAT-004] AWS Infrastructure Bootstrap (CDK)" \
  --label "story,phase-0,devops" \
  --milestone "Phase 0: Foundation & Tooling" \
  --body "## Story: AWS Infrastructure Bootstrap

**Parent Epic:** #1
**Branch:** \`feature/KHAT-004-aws-cdk-bootstrap\`

### User Story
As a developer, I want all AWS infrastructure defined as code so that environments are reproducible and changes are reviewed before deployment.

### Acceptance Criteria
- [ ] CDK stack provisions: EC2 t2.micro, RDS PostgreSQL t3.micro, DynamoDB table, S3 buckets, CloudWatch log groups
- [ ] All secrets in Parameter Store — none in CDK code
- [ ] \`cdk diff\` runs in CI on infra changes (preview only)
- [ ] \`cdk deploy\` requires manual approval step
- [ ] RDS automated backups enabled (to S3, within free tier)

### AWS Services (all free tier)
- EC2 t2.micro (750 hrs/month)
- RDS PostgreSQL t3.micro (750 hrs + 20GB)
- DynamoDB (25GB + 25 WCU/RCU)
- S3 (5GB)
- CloudWatch (5GB logs)

### Test Requirements
- [ ] \`cdk synth\` produces valid CloudFormation template
- [ ] \`cdk diff\` shows no unintended changes on clean run" 2>/dev/null || true

gh issue create \
  --repo "$REPO" \
  --title "📖 [KHAT-005] Docker Compose Stack on EC2" \
  --label "story,phase-0,devops" \
  --milestone "Phase 0: Foundation & Tooling" \
  --body "## Story: Docker Compose Stack on EC2

**Parent Epic:** #1
**Branch:** \`feature/KHAT-005-docker-compose-ec2\`

### User Story
As a developer, I want all backend services running as Docker containers on a single EC2 t2.micro so that the full stack can be deployed and updated with one command.

### Services in Compose Stack
- Nginx (reverse proxy + SSL via Certbot)
- NestJS API
- Keycloak
- PowerSync Server
- Grafana OSS

### Acceptance Criteria
- [ ] All services start with \`docker compose -f docker-compose.prod.yml up -d\`
- [ ] Nginx serves HTTPS with valid Let's Encrypt certificate
- [ ] Each service has memory limits (total must stay under 900MB for t2.micro 1GB RAM)
- [ ] GitHub Actions deploys updated stack via SSH on merge to main
- [ ] Health check endpoints respond for all services

### Test Requirements
- [ ] Deploy smoke test: \`/api/v1/health\` returns 200 after deploy
- [ ] Memory usage verified under 900MB total" 2>/dev/null || true

gh issue create \
  --repo "$REPO" \
  --title "📖 [KHAT-006] Keycloak RBAC Configuration" \
  --label "story,phase-0,devops,backend" \
  --milestone "Phase 0: Foundation & Tooling" \
  --body "## Story: Keycloak RBAC Configuration

**Parent Epic:** #1
**Branch:** \`feature/KHAT-006-keycloak-rbac\`

### User Story
As a developer, I want all user roles configured in Keycloak and exported as a realm JSON so that auth is reproducible across environments.

### Roles to Configure
- \`shopkeeper\` — Full POS access, scoped to their shop
- \`customer\` — Storefront browsing and order placement
- \`ca_auditor\` — View-only: reports and GST exports
- \`support\` — View-only: shop and customer data
- \`marketing\` — View-only: analytics
- \`sales\` — View-only: acquisition metrics
- \`super_admin\` — Full platform access

### Acceptance Criteria
- [ ] All 7 roles configured in realm \`khatavani\`
- [ ] Client apps configured: \`khatavani-api\`, \`khatavani-mobile\`, \`khatavani-desktop\`
- [ ] Realm exported to \`infra/keycloak/khatavani-realm.json\`
- [ ] JWT tokens contain correct role claims

### Test Requirements
- [ ] Integration test: each role JWT is valid and contains correct claims
- [ ] Integration test: cross-role endpoint access returns 403" 2>/dev/null || true

gh issue create \
  --repo "$REPO" \
  --title "📖 [KHAT-007] Documentation-as-Code (VitePress + OpenAPI)" \
  --label "story,phase-0,docs" \
  --milestone "Phase 0: Foundation & Tooling" \
  --body "## Story: Documentation-as-Code Setup

**Parent Epic:** #1
**Branch:** \`feature/KHAT-007-vitepress-openapi\`

### User Story
As a developer, I want API documentation and architecture docs auto-published so that the docs are always in sync with the code.

### Acceptance Criteria
- [ ] VitePress site scaffolded in \`apps/docs/\` with no legacy framework dependencies
- [ ] GitHub Actions publishes docs to GitHub Pages on merge to main
- [ ] NestJS API reference (RapiDoc) available at \`/api/docs\` in development
- [ ] OpenAPI JSON exported from NestJS and linked from the VitePress site
- [ ] ADR index page lists all ADRs in \`docs/adr/\`
- [ ] CI enforces: new NestJS endpoints must have \`@ApiOperation\` decorator

### Test Requirements
- [ ] CI step fails when a controller method lacks \`@ApiOperation\`
- [ ] VitePress build succeeds with no broken links" 2>/dev/null || true

echo "✅ Phase 0 story issues created"
echo ""
echo "═══════════════════════════════════════════════════════════"
echo "✅ GitHub setup complete!"
echo ""
echo "Next steps (do these manually in GitHub Settings):"
echo ""
echo "1. Branch Protection — main:"
echo "   Settings → Branches → Add rule → Branch name: main"
echo "   ✅ Require a pull request before merging"
echo "   ✅ Require status checks to pass (select: Lint & Type Check, Unit Tests)"
echo "   ✅ Do not allow bypassing the above settings"
echo ""
echo "2. Branch Protection — develop:"
echo "   Same as above but for develop branch"
echo ""
echo "3. GitHub Secrets (Settings → Secrets → Actions):"
echo "   AWS_ACCESS_KEY_ID     — IAM user key for ECR push"
echo "   AWS_SECRET_ACCESS_KEY — IAM user secret"
echo "   EC2_HOST              — Your EC2 public IP or domain"
echo "   EC2_SSH_KEY           — Private key for EC2 SSH"
echo "   SEMGREP_APP_TOKEN     — From semgrep.dev (free account)"
echo ""
echo "4. GitHub Project Board:"
echo "   Projects → New Project → Board view"
echo "   Columns: Backlog | In Progress | Needs Review | Done"
echo "═══════════════════════════════════════════════════════════"
