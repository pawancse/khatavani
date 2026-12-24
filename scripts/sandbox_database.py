#!/usr/bin/env python3
from pathlib import Path
import re
import subprocess
from urllib.parse import quote, unquote, urlencode, urlsplit

import sandbox_runtime_config as config


KEYCLOAK_SCHEMA_SQL = """\
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'keycloak') THEN
    EXECUTE 'CREATE SCHEMA keycloak';
  END IF;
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
ROLE = re.compile(r"[a-z][a-z0-9_]{0,62}\Z")
ROLE_PASSWORD = re.compile(r"[A-Za-z0-9_-]{32,128}\Z")


def initial_roles_sql(api_user, api_password, keycloak_user, keycloak_password):
    for role in (api_user, keycloak_user):
        if not isinstance(role, str) or not ROLE.fullmatch(role) or role.startswith("pg_"):
            raise ValueError("Sandbox database role name is invalid.")
    if api_user == keycloak_user:
        raise ValueError("Sandbox database roles must be distinct.")
    for password in (api_password, keycloak_password):
        if not isinstance(password, str) or not ROLE_PASSWORD.fullmatch(password):
            raise ValueError("Sandbox database role password is invalid.")

    def literal(value):
        return "'" + value.replace("'", "''") + "'"

    return f"""\
BEGIN;
SET LOCAL standard_conforming_strings = on;
DO $sandbox$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname IN ({literal(api_user)}, {literal(keycloak_user)})) THEN
    RAISE EXCEPTION 'Sandbox database roles already exist';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'keycloak') OR
     EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public') THEN
    RAISE EXCEPTION 'Sandbox database is not fresh';
  END IF;
END;
$sandbox$;
CREATE ROLE "{api_user}" LOGIN PASSWORD {literal(api_password)};
CREATE ROLE "{keycloak_user}" LOGIN PASSWORD {literal(keycloak_password)};
GRANT CONNECT ON DATABASE khatavani TO "{api_user}", "{keycloak_user}";
GRANT USAGE, CREATE ON SCHEMA public TO "{api_user}";
CREATE SCHEMA keycloak AUTHORIZATION "{keycloak_user}";
REVOKE ALL ON SCHEMA keycloak FROM PUBLIC;
COMMIT;
""".encode("utf-8")


def bootstrap_database(payload, endpoint, port, admin_url, repository, image, ca_file):
    values = config.parse_parameters(payload, endpoint, port)
    if not isinstance(admin_url, str):
        raise ValueError("Sandbox database administrator connection is invalid.")
    admin_values = {**values, "DATABASE_URL": admin_url}
    config.check_database_urls(admin_values, endpoint, port)
    api = urlsplit(values["DATABASE_URL"])
    admin = urlsplit(admin_url)
    api_user = unquote(api.username, errors="strict")
    admin_user = unquote(admin.username, errors="strict")
    if admin_user == api_user:
        raise ValueError("Sandbox database administrator must be a separate user.")
    sql = initial_roles_sql(
        api_user, unquote(api.password, errors="strict"),
        values["KEYCLOAK_DB_USERNAME"], values["KEYCLOAK_DB_PASSWORD"],
    )
    run_database_command(
        "initial role and schema setup", admin_url, repository, image, ca_file,
        ["db", "execute", "--stdin", "--schema", "services/api/prisma/schema.prisma"], sql,
    )


def run_database_command(stage, url, repository, image, ca_file, command, data):
    if not isinstance(repository, str) or not isinstance(image, str) \
            or not REPOSITORY.fullmatch(repository) or not image.startswith(repository + "@") \
            or not DIGEST.fullmatch(image[len(repository) + 1:]):
        raise ValueError("The API image does not match the discovered sandbox repository and digest.")
    ca = Path(ca_file).resolve(strict=True)
    if not ca.is_file() or "," in str(ca) or "\n" in str(ca) or "\r" in str(ca):
        raise ValueError("The RDS CA file path is invalid.")
    base = [
        "/usr/bin/docker", "--host", "unix:///var/run/docker.sock",
        "run", "--rm", "--interactive", "--env", "DATABASE_URL",
        "--mount", f"type=bind,src={ca},dst=/run/khatavani-rds/ca.pem,readonly",
        image, "node", "node_modules/prisma/build/index.js",
    ]
    env = {
        "PATH": "/usr/sbin:/usr/bin:/sbin:/bin",
        "HOME": "/root",
        "LC_ALL": "C",
        "DATABASE_URL": url,
    }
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


def prepare_database(payload, endpoint, port, repository, image, ca_file):
    values = config.parse_parameters(payload, endpoint, port)
    username = quote(values["KEYCLOAK_DB_USERNAME"], safe="")
    password = quote(values["KEYCLOAK_DB_PASSWORD"], safe="")
    options = urlencode({
        "schema": "public",
        "sslmode": "require",
        "sslaccept": "strict",
        "sslrootcert": "/run/khatavani-rds/ca.pem",
    })
    keycloak_url = f"postgresql://{username}:{password}@{endpoint}:{port}/khatavani?{options}"
    run_database_command(
        "Keycloak schema setup",
        keycloak_url,
        repository, image, ca_file,
        ["db", "execute", "--stdin", "--schema", "services/api/prisma/schema.prisma"],
        KEYCLOAK_SCHEMA_SQL.encode("utf-8"),
    )
    run_database_command(
        "Prisma migration",
        values["DATABASE_URL"],
        repository, image, ca_file,
        ["migrate", "deploy", "--schema", "services/api/prisma/schema.prisma"],
        b"",
    )
