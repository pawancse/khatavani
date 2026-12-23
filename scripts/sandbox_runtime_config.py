#!/usr/bin/env python3
import argparse
import json
import os
import subprocess
import sys
from urllib.parse import parse_qs, unquote, urlsplit


PREFIX = "/khatavani/sandbox/runtime/"
REQUIRED = (
    "DATABASE_URL",
    "KEYCLOAK_DB_URL",
    "KEYCLOAK_DB_USERNAME",
    "KEYCLOAK_DB_PASSWORD",
    "KEYCLOAK_ADMIN",
    "KEYCLOAK_ADMIN_PASSWORD",
    "GRAFANA_ADMIN_USER",
    "GRAFANA_ADMIN_PASSWORD",
)


def parse_parameters(payload, endpoint, port):
    if not isinstance(payload, dict) or payload.get("InvalidParameters") != []:
        raise ValueError("Runtime parameters are missing or invalid.")
    if not isinstance(endpoint, str) or not endpoint or not isinstance(port, int) or not 1 <= port <= 65535:
        raise ValueError("Verified sandbox database endpoint is invalid.")
    parameters = payload.get("Parameters")
    if not isinstance(parameters, list):
        raise ValueError("Runtime parameter response is invalid.")

    values = {}
    for parameter in parameters:
        if not isinstance(parameter, dict):
            raise ValueError("Runtime parameter response is invalid.")
        name = parameter.get("Name")
        if not isinstance(name, str) or not name.startswith(PREFIX):
            raise ValueError("Runtime parameter is outside the sandbox path.")
        key = name[len(PREFIX):]
        value = parameter.get("Value")
        if key not in REQUIRED or key in values:
            raise ValueError("Runtime parameter names are unexpected or duplicated.")
        if parameter.get("Type") != "SecureString":
            raise ValueError("Runtime parameters must be SecureString values.")
        if not isinstance(value, str) or not value or any(c in value for c in "\x00\r\n"):
            raise ValueError("Runtime parameter values must be nonempty single-line strings.")
        values[key] = value
    if set(values) != set(REQUIRED):
        raise ValueError("Required runtime parameters are missing.")

    check_database_urls(values, endpoint, port)
    return values


def check_database_urls(values, endpoint, port):
    api = urlsplit(values["DATABASE_URL"])
    jdbc = values["KEYCLOAK_DB_URL"]
    if not jdbc.startswith("jdbc:"):
        raise ValueError("Keycloak database URL is invalid.")
    keycloak = urlsplit(jdbc[5:])
    try:
        matches = (
            api.scheme in ("postgres", "postgresql")
            and keycloak.scheme == "postgresql"
            and api.hostname == endpoint.lower()
            and keycloak.hostname == endpoint.lower()
            and (api.port if api.port is not None else 5432) == port
            and (keycloak.port if keycloak.port is not None else 5432) == port
            and api.path == "/khatavani"
            and keycloak.path == "/khatavani"
            and bool(api.username)
            and bool(api.password)
            and keycloak.username is None
            and keycloak.password is None
            and not api.fragment
            and not keycloak.fragment
        )
    except ValueError:
        matches = False
    if not matches:
        raise ValueError("Database URLs do not match the verified sandbox database.")
    if unquote(api.username, errors="strict") == values["KEYCLOAK_DB_USERNAME"]:
        raise ValueError("Keycloak must use a separate database user.")
    api_query = parse_qs(api.query, keep_blank_values=True)
    keycloak_query = parse_qs(keycloak.query, keep_blank_values=True)
    if set(api_query) - {
        "schema", "sslmode", "sslaccept", "sslrootcert",
        "connection_limit", "connect_timeout", "pool_timeout", "socket_timeout",
    } or set(keycloak_query) != {"currentSchema", "sslmode", "sslrootcert"}:
        raise ValueError("Database URL options are unexpected.")
    if any(len(value) != 1 for value in api_query.values()):
        raise ValueError("API database URL options are duplicated.")
    if api_query.get("schema", ["public"]) != ["public"]:
        raise ValueError("API database schema must be public.")
    if keycloak_query.get("currentSchema") != ["keycloak"]:
        raise ValueError("Keycloak database schema must be keycloak.")
    if (
        api_query.get("sslmode") != ["require"]
        or api_query.get("sslaccept") != ["strict"]
        or api_query.get("sslrootcert") != ["/run/khatavani-rds/ca.pem"]
        or keycloak_query.get("sslmode") != ["verify-full"]
        or keycloak_query.get("sslrootcert") != ["/run/khatavani-rds/ca.pem"]
    ):
        raise ValueError("Database URLs must require verified TLS.")


def write_env_file(path, values):
    lines = []
    for key in REQUIRED:
        value = values[key].replace("\\", "\\\\").replace('"', '\\"').replace("$", "$$")
        lines.append(f'{key}="{value}"\n')
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as output:
            output.writelines(lines)
    except OSError:
        os.unlink(path)
        raise


def fetch_parameters():
    try:
        result = subprocess.run(
            [
                "aws", "ssm", "get-parameters", "--region", "us-east-2",
                "--names", *(PREFIX + name for name in REQUIRED),
                "--with-decryption", "--output", "json", "--no-cli-pager",
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
            timeout=90,
        )
    except subprocess.TimeoutExpired as error:
        raise ValueError("Sandbox parameter retrieval timed out.") from error
    if result.returncode != 0:
        raise ValueError("Sandbox parameter retrieval failed.")
    return json.loads(result.stdout)


def main():
    parser = argparse.ArgumentParser(description="Prepare private sandbox runtime configuration.")
    parser.add_argument("--expected-endpoint", required=True)
    parser.add_argument("--expected-port", required=True, type=int)
    parser.add_argument("--output", required=True)
    parser.add_argument(
        "--from-ssm", action="store_true",
        help="Retrieve the fixed sandbox SecureString parameters using the current AWS identity.",
    )
    args = parser.parse_args()
    if args.from_ssm:
        try:
            payload = fetch_parameters()
        except (ValueError, OSError, UnicodeDecodeError):
            print("Sandbox runtime parameter retrieval failed; check SSM access and availability.", file=sys.stderr)
            return 1
    else:
        try:
            payload = json.load(sys.stdin)
        except (ValueError, OSError, UnicodeDecodeError):
            print("Sandbox runtime parameter input is invalid.", file=sys.stderr)
            return 1
    try:
        values = parse_parameters(payload, args.expected_endpoint, args.expected_port)
        write_env_file(args.output, values)
    except (ValueError, OSError):
        print("Sandbox runtime configuration validation or secure file creation failed.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
