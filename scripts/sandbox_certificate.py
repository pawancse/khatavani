#!/usr/bin/env python3
import argparse
import os
from pathlib import Path
import subprocess
import sys


ORIGIN_HOST = "origin.sandbox.khatavani.in"
MIN_VALIDITY_SECONDS = 7 * 24 * 60 * 60
MAX_FILE_BYTES = 1024 * 1024


def verify_certificate(directory):
    root = Path(directory).resolve(strict=True)
    if not root.is_dir():
        raise ValueError("Certificate directory is invalid.")
    certificate = root / "fullchain.pem"
    key = root / "privkey.pem"
    for path in (certificate, key):
        if not path.is_file() or not 0 < path.stat().st_size <= MAX_FILE_BYTES:
            raise ValueError("Certificate or private key file is missing or invalid.")

    env = os.environ.copy()
    for name in ("SSL_CERT_FILE", "SSL_CERT_DIR", "OPENSSL_CONF", "OPENSSL_MODULES"):
        env.pop(name, None)

    def openssl(arguments):
        try:
            result = subprocess.run(
                ["openssl", *arguments],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                env=env,
                check=False,
                timeout=30,
            )
        except subprocess.TimeoutExpired as error:
            raise ValueError("Certificate validation timed out.") from error
        if result.returncode != 0:
            raise ValueError("Certificate validation failed.")
        return result.stdout

    openssl(["x509", "-in", str(certificate), "-noout", "-checkend", str(MIN_VALIDITY_SECONDS)])
    openssl([
        "verify", "-purpose", "sslserver", "-verify_hostname", ORIGIN_HOST,
        "-untrusted", str(certificate), str(certificate),
    ])
    certificate_key = openssl(["x509", "-in", str(certificate), "-pubkey", "-noout"])
    private_key = openssl(["pkey", "-in", str(key), "-pubout"])
    if not certificate_key.strip() or certificate_key.strip() != private_key.strip():
        raise ValueError("Certificate and private key do not match.")


def main():
    parser = argparse.ArgumentParser(description="Validate the sandbox origin certificate.")
    parser.add_argument("--tls-dir", required=True, type=Path)
    args = parser.parse_args()
    try:
        verify_certificate(args.tls_dir)
    except (OSError, ValueError):
        print("Sandbox origin certificate validation failed; inspect it privately.", file=sys.stderr)
        return 1
    print("Sandbox origin certificate validation passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
