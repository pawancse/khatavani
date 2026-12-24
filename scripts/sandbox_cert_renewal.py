#!/usr/bin/env python3
import hashlib
import json
import re
import ssl
import subprocess
import sys
import time
from pathlib import Path

import sandbox_certificate as certificate


PROJECT = "khatavani-sandbox"
TLS_ROOT = "/etc/letsencrypt"
ACME_ROOT = "/var/lib/khatavani/acme"
LIVE_DIR = Path(TLS_ROOT) / "live" / certificate.ORIGIN_HOST
CONTAINER_ID = re.compile(r"[0-9a-f]{64}\Z")
DOCKER = ["/usr/bin/docker", "--host", "unix:///var/run/docker.sock"]
COMMAND_ENV = {"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "HOME": "/root", "LC_ALL": "C"}


def command(args, stage, *, timeout=900):
    try:
        result = subprocess.run(
            args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            env=COMMAND_ENV, check=False, timeout=timeout,
        )
    except subprocess.TimeoutExpired as error:
        raise ValueError(f"{stage} timed out; its state requires private investigation.") from error
    if result.returncode != 0:
        raise ValueError(f"{stage} failed; inspect the target privately.")
    return result.stdout


def nginx_container():
    output = command([
        *DOCKER, "ps", "--no-trunc", "--quiet",
        "--filter", f"label=com.docker.compose.project={PROJECT}",
        "--filter", "label=com.docker.compose.service=nginx",
        "--filter", "status=running",
    ], "Sandbox Nginx discovery")
    try:
        names = output.decode("ascii").splitlines()
    except UnicodeDecodeError as error:
        raise ValueError("Sandbox Nginx discovery returned invalid output.") from error
    if len(names) != 1 or not CONTAINER_ID.fullmatch(names[0]):
        raise ValueError("Sandbox Nginx container is missing or ambiguous.")
    container_id = names[0]
    inspection = command([
        *DOCKER, "inspect", "--type", "container", container_id,
    ], "Sandbox Nginx inspection")
    try:
        result = json.loads(inspection)
    except (ValueError, UnicodeDecodeError) as error:
        raise ValueError("Sandbox Nginx inspection returned invalid output.") from error
    if not isinstance(result, list) or len(result) != 1 or not isinstance(result[0], dict):
        raise ValueError("Sandbox Nginx inspection returned invalid output.")
    container = result[0]
    config = container.get("Config")
    labels = config.get("Labels") if isinstance(config, dict) else None
    state = container.get("State")
    mounts = container.get("Mounts")
    if (
        container.get("Id") != container_id
        or not isinstance(labels, dict)
        or labels.get("com.docker.compose.project") != PROJECT
        or labels.get("com.docker.compose.service") != "nginx"
        or not isinstance(state, dict)
        or state.get("Running") is not True
        or not isinstance(mounts, list)
    ):
        raise ValueError("Sandbox Nginx identity or status is unexpected.")
    for source, target in (
        (f"{TLS_ROOT}/live/{certificate.ORIGIN_HOST}", f"/run/khatavani-tls/live/{certificate.ORIGIN_HOST}"),
        (f"{TLS_ROOT}/archive/{certificate.ORIGIN_HOST}", f"/run/khatavani-tls/archive/{certificate.ORIGIN_HOST}"),
        (ACME_ROOT, "/var/www/certbot"),
    ):
        matching = [
            mount for mount in mounts if isinstance(mount, dict) and mount.get("Destination") == target
        ]
        if (
            len(matching) != 1
            or matching[0].get("Type") != "bind"
            or matching[0].get("Source") != source
            or matching[0].get("RW") is not False
        ):
            raise ValueError("Sandbox Nginx certificate or challenge mount is unexpected.")
    return container_id


def verify_lineage_names():
    output = command([
        "/usr/bin/openssl", "x509", "-in", str(LIVE_DIR / "fullchain.pem"),
        "-noout", "-ext", "subjectAltName",
    ], "Sandbox certificate lineage inspection")
    try:
        names = [line.strip() for line in output.decode("ascii").splitlines()]
    except UnicodeDecodeError as error:
        raise ValueError("Sandbox certificate lineage inspection returned invalid output.") from error
    if names != ["X509v3 Subject Alternative Name:", f"DNS:{certificate.ORIGIN_HOST}"]:
        raise ValueError("Sandbox certificate lineage must contain only the origin hostname.")


def leaf_fingerprint(pem):
    start = pem.find(b"-----BEGIN CERTIFICATE-----")
    marker = b"-----END CERTIFICATE-----"
    end = pem.find(marker, start)
    if start < 0 or end < 0:
        raise ValueError("Sandbox certificate data is invalid.")
    try:
        der = ssl.PEM_cert_to_DER_cert(pem[start:end + len(marker)].decode("ascii"))
    except (UnicodeDecodeError, ValueError) as error:
        raise ValueError("Sandbox certificate data is invalid.") from error
    return hashlib.sha256(der).digest()


def verify_served_certificate():
    expected = leaf_fingerprint((LIVE_DIR / "fullchain.pem").read_bytes())
    for attempt in range(10):
        output = command([
            "/usr/bin/openssl", "s_client", "-connect", "127.0.0.1:443",
            "-servername", certificate.ORIGIN_HOST, "-verify_hostname", certificate.ORIGIN_HOST,
            "-verify_return_error", "-showcerts",
        ], "Sandbox Nginx TLS verification", timeout=20)
        if leaf_fingerprint(output) == expected:
            return
        if attempt < 9:
            time.sleep(1)
    raise ValueError("Sandbox Nginx did not serve the renewed certificate.")


def renew():
    container_id = nginx_container()
    verify_lineage_names()
    command([
        "/usr/bin/certbot", "renew", "--cert-name", certificate.ORIGIN_HOST,
        "--webroot", "--webroot-path", ACME_ROOT, "--non-interactive",
        "--no-directory-hooks", "--quiet",
    ], "Sandbox certificate renewal")
    certificate.verify_certificate(LIVE_DIR)
    command([*DOCKER, "exec", container_id, "nginx", "-t"], "Sandbox Nginx validation")
    command([*DOCKER, "exec", container_id, "nginx", "-s", "reload"], "Sandbox Nginx reload")
    verify_served_certificate()


def main():
    try:
        renew()
    except (OSError, ValueError):
        print(
            "Sandbox certificate renewal failed; inspect certificate and Nginx state privately.",
            file=sys.stderr,
        )
        return 1
    print("Sandbox certificate renewal and Nginx reload passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
