#!/usr/bin/env python3
import os
from pathlib import Path
import re
import subprocess
from urllib.parse import quote, urlencode

import sandbox_runtime_config as config


KEYCLOAK_SCHEMA_SQL = """\
CREATE SCHEMA IF NOT EXISTS keycloak;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_namespace
    WHERE nspname = 'keycloak' AND nspowner = (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user)
  ) THEN
    RAISE EXCEPTION 'The keycloak schema is not owned by the configured user';
  END IF;
END;
$$;
"""

REPOSITORY = re.compile(
    r"[0-9]{12}\.dkr\.ecr\.us-east-2\.amazonaws\.com/khatavani-api-sandbox\Z"
)
DIGEST = re.compile(r"sha256:[0-9a-f]{64}\Z")


def prepare_database(payload, endpoint, port, repository, image, ca_file):
    values = config.parse_parameters(payload, endpoint, port)
    if not isinstance(repository, str) or not isinstance(image, str) \
            or not REPOSITORY.fullmatch(repository) or not image.startswith(repository + "@") \
            or not DIGEST.fullmatch(image[len(repository) + 1:]):
        raise ValueError("The API image does not match the discovered sandbox repository and digest.")
    ca = Path(ca_file).resolve(strict=True)
    if not ca.is_file() or "," in str(ca) or "\n" in str(ca) or "\r" in str(ca):
        raise ValueError("The RDS CA file path is invalid.")

    username = quote(values["KEYCLOAK_DB_USERNAME"], safe="")
    password = quote(values["KEYCLOAK_DB_PASSWORD"], safe="")
    options = urlencode({
        "schema": "public",
        "sslmode": "require",
        "sslaccept": "strict",
        "sslrootcert": "/run/khatavani-rds/ca.pem",
    })
    keycloak_url = f"postgresql://{username}:{password}@{endpoint}:{port}/khatavani?{options}"
    base = [
        "docker", "run", "--rm", "--interactive", "--env", "DATABASE_URL",
        "--mount", f"type=bind,src={ca},dst=/run/khatavani-rds/ca.pem,readonly",
        image, "node", "node_modules/prisma/build/index.js",
    ]

    def run(stage, url, command, data):
        env = os.environ.copy()
        env["DATABASE_URL"] = url
        try:
            result = subprocess.run(
                base + command, input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                env=env, check=False, timeout=900,
            )
        except subprocess.TimeoutExpired as error:
            raise ValueError(
                f"Sandbox {stage} timed out; it may still be running and requires investigation."
            ) from error
        if result.returncode != 0:
            raise ValueError(f"Sandbox {stage} failed; inspect the target privately.")

    run(
        "Keycloak schema setup",
        keycloak_url,
        ["db", "execute", "--stdin", "--schema", "services/api/prisma/schema.prisma"],
        KEYCLOAK_SCHEMA_SQL.encode("utf-8"),
    )
    run(
        "Prisma migration",
        values["DATABASE_URL"],
        ["migrate", "deploy", "--schema", "services/api/prisma/schema.prisma"],
        b"",
    )
