# Deployment

Khatavani runs on a single EC2 t2.micro (ap-south-1) during development and beta. All services run as Docker Compose containers. See [ADR-005](../adr/adr-005-docker-compose-on-ec2) for the full rationale.

## Infrastructure overview

| Layer              | Service                 | Notes                                 |
| ------------------ | ----------------------- | ------------------------------------- |
| Compute            | EC2 t2.micro            | Amazon Linux 2023, 8 GB gp3           |
| Database           | RDS PostgreSQL t3.micro | 20 GB gp2, single-AZ                  |
| Event ledger       | DynamoDB                | PAY_PER_REQUEST, ap-south-1           |
| Object storage     | S3                      | Versioned, IA lifecycle after 30 days |
| Container registry | ECR                     | Lifecycle: keep last 3 tagged images  |
| Secrets            | SSM Parameter Store     | All runtime config — free tier        |
| Logs               | CloudWatch              | 30-day retention, 3 log groups        |
| Access             | SSM Session Manager     | No SSH port required                  |

All infrastructure is managed by the AWS CDK stack at `infra/aws/`. Before
deploying, obtain the required AWS cost approval and create the password
parameter for the exact stage that will be deployed. Create this parameter
before `cdk deploy` because the RDS construct requires it during provisioning:

```bash
export STAGE=dev
aws ssm put-parameter \
  --name "/khatavani/${STAGE}/rds/password" \
  --value "$(openssl rand -base64 32)" \
  --type SecureString \
  --region ap-south-1

export CDK_DEFAULT_ACCOUNT=<your-account-id>
export CDK_DEFAULT_REGION=ap-south-1
cd infra/aws
npx cdk deploy -c "stageName=${STAGE}"
```

The CDK security group uses SSM Session Manager and does not require public SSH.
The optional bootstrap helper `scripts/aws-setup.ps1` keeps SSH closed by
default; only pass `-SshCidr <operator-cidr>` when direct SSH is required. The
helper accepts restricted IPv4 networks (`/24` through `/32`) and removes
unapproved port-22 ingress rules.

## First-time EC2 setup

After CDK creates the EC2 instance:

1. **Populate runtime parameters** under the matching stage, such as `/khatavani/prod/runtime/`:

   ```bash
   aws ssm put-parameter --name "/khatavani/prod/runtime/DATABASE_URL" \
     --value "postgresql://khatavani:<password>@<rds-endpoint>:5432/khatavani" \
     --type SecureString --region ap-south-1
   # Repeat for KEYCLOAK_URL, KEYCLOAK_REALM, KEYCLOAK_CLIENT_SECRET, etc.
   ```

2. **Obtain the SSL certificate** via Certbot (one-time):

   ```bash
   # Connect via SSM Session Manager
   aws ssm start-session --target <instance-id> --region ap-south-1

   # On the EC2 instance
   docker run --rm -p 80:80 \
     -v khatavani_certbot_certs:/etc/letsencrypt \
     -v khatavani_certbot_webroot:/var/www/certbot \
     certbot/certbot certonly \
     --standalone -d khatavani.in --email admin@khatavani.in --agree-tos
   ```

3. **Configure GitHub secrets** (used by the current SSH-based deployment workflow):
   - `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`
   - `EC2_HOST` — public IP from CDK output `KhatavaniEc2PublicIp-prod`
   - `EC2_SSH_KEY` — private key for ec2-user
   - `EC2_HOST_FINGERPRINT` — from `ssh-keyscan <ec2-host>`
   - `DOMAIN` — `khatavani.in`

## Deploying a new version

Merge to `main` triggers the Docker Build & Push workflow automatically. To deploy manually:

1. Go to **Actions → Docker Build & Push to ECR → Run workflow**
2. Select stage: `prod`
3. Enter domain: `khatavani.in`
4. Enable **Deploy to EC2**: ✅

The workflow:

1. Runs tests and builds the Docker image
2. Pushes to ECR (keeps last 3 images)
3. SCPs `deploy.sh` and Compose files to EC2
4. Runs `deploy.sh` via SSH, which fetches SSM params, pulls the image, applies
   committed Prisma migrations with the production Prisma CLI, restarts the
   API, health-checks, and records the deployed SHA.

## Switching stages

Only one stage (dev or prod) runs at a time on the shared EC2. Stage volumes are independent — switching does not delete data. Use the manual workflow dispatch and select the desired stage.

## Rollback

```bash
# Find the previous SHA
aws ssm get-parameter --name "/khatavani/prod/deploys/last-sha" --region ap-south-1

# Re-run the workflow with the previous image tag, or on EC2:
export KHATAVANI_API_IMAGE=<ecr-registry>/khatavani-api:<previous-sha>
docker compose -f docker-compose.prod.yml up -d --no-deps api
```
