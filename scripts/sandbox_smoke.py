#!/usr/bin/env python3
import http.client
import json
import sys


API_HOST = "api.sandbox.khatavani.in"
DOCS_HOST = "sandbox.khatavani.in"
ISSUER = f"https://{API_HOST}/auth/realms/khatavani"
MAX_RESPONSE_BYTES = 2 * 1024 * 1024


def fetch(host, path):
    connection = http.client.HTTPSConnection(host, timeout=15)
    try:
        connection.request("GET", path, headers={"Accept": "*/*"})
        response = connection.getresponse()
        body = response.read(MAX_RESPONSE_BYTES + 1)
        if len(body) > MAX_RESPONSE_BYTES:
            raise ValueError("Response exceeds the safety limit.")
        return response.status, body
    finally:
        connection.close()


def check_status(fetch_response, label, host, path, expected):
    status, body = fetch_response(host, path)
    if status != expected:
        raise ValueError(f"{label} returned an unexpected HTTP status.")
    return body


def json_object(body, label):
    try:
        value = json.loads(body)
    except (ValueError, UnicodeDecodeError) as error:
        raise ValueError(f"{label} returned invalid JSON.") from error
    if not isinstance(value, dict):
        raise ValueError(f"{label} returned invalid JSON.")
    return value


def smoke(fetch_response=fetch):
    health = check_status(fetch_response, "API health", API_HOST, "/api/v1/health", 200)
    if json_object(health, "API health").get("status") != "ok":
        raise ValueError("API health did not report healthy.")

    discovery = check_status(
        fetch_response, "Keycloak discovery", API_HOST,
        "/auth/realms/khatavani/.well-known/openid-configuration", 200,
    )
    if json_object(discovery, "Keycloak discovery").get("issuer") != ISSUER:
        raise ValueError("Keycloak issuer does not match the sandbox.")

    api_spec = check_status(fetch_response, "OpenAPI", API_HOST, "/api/docs-json", 200)
    info = json_object(api_spec, "OpenAPI").get("info")
    if not isinstance(info, dict) or info.get("title") != "Khatavani API":
        raise ValueError("OpenAPI did not identify the sandbox API.")

    check_status(fetch_response, "Unauthenticated API", API_HOST, "/api/v1/auth/me", 401)
    check_status(fetch_response, "Keycloak administration", API_HOST, "/auth/admin", 404)
    check_status(fetch_response, "Keycloak administration", API_HOST, "/auth/admin/realms", 404)
    check_status(fetch_response, "Grafana exposure", API_HOST, "/grafana/", 404)
    docs = check_status(fetch_response, "GitHub Pages", DOCS_HOST, "/dev/docs/", 200)
    if b"Khatavani" not in docs:
        raise ValueError("GitHub Pages did not return the expected documentation.")


def main():
    try:
        smoke()
    except (OSError, http.client.HTTPException, ValueError):
        print("Sandbox smoke checks failed; inspect the HTTPS endpoints privately.", file=sys.stderr)
        return 1
    print("Sandbox viewer HTTPS, health, access boundaries, and Pages checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
