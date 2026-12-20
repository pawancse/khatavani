# Getting Started

## Prerequisites

| Tool           | Minimum version |
| -------------- | --------------- |
| Node.js        | 20.0.0          |
| npm            | 10.0.0          |
| Docker Desktop | 4.x             |
| Git            | 2.x             |

## Clone and install

```bash
git clone https://github.com/khatavani-app/khatavani.git
cd khatavani
npm install
```

## Start the local development stack

The dev stack runs PostgreSQL, LocalStack (DynamoDB + S3 + SSM), Keycloak, PowerSync, Grafana, and Adminer in Docker Compose:

```bash
docker compose -f infra/docker/docker-compose.dev.yml up -d
```

Services once running:

| Service    | URL                   | Purpose                                       |
| ---------- | --------------------- | --------------------------------------------- |
| Keycloak   | `http://localhost:8080` | Auth — admin/admin_dev_password               |
| PostgreSQL | localhost:5432        | Primary DB — khatavani/khatavani_dev_password |
| LocalStack | `http://localhost:4566` | DynamoDB, S3, SSM emulation                   |
| PowerSync  | `http://localhost:8090` | Offline sync                                  |
| Grafana    | `http://localhost:3001` | Metrics — admin/grafana_dev_password          |
| Adminer    | `http://localhost:8888` | DB GUI                                        |

## Configure the API

```bash
cp services/api/.env.example services/api/.env.local
# Edit .env.local — the defaults match the dev Docker stack
```

## Run everything

```bash
# Start the NestJS API in watch mode
npm run dev --workspace=services/api

# Or run all packages via Turborepo
npm run dev
```

The API starts at `http://localhost:3000`.
RapiDoc is at `http://localhost:3000/api/docs`.

## Run tests

```bash
# All unit tests with coverage
npm run test:coverage

# Single workspace
npm run test:coverage --workspace=services/api

# CDK infrastructure tests
cd infra/aws && npm test
```

## Lint and type-check

```bash
npm run lint
npm run type-check
```

## Keycloak: import the realm

The dev Docker Compose automatically imports the realm on first start via `--import-realm`. If you need to re-import manually:

1. Open Keycloak at `http://localhost:8080`
2. Sign in as `admin` / `admin_dev_password`
3. Create realm → Import → select `infra/keycloak/khatavani-realm.json`

## Environment variables

All variables are documented in `services/api/.env.example`. In production, every value comes from AWS Parameter Store at `/khatavani/{stage}/runtime/{KEY}`. Never commit real values to the repository.
