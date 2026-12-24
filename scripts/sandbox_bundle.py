#!/usr/bin/env python3
import argparse
import gzip
import hashlib
import io
import os
from pathlib import Path, PurePosixPath
import re
import sys
import tarfile
import zlib


FILES = (
    "infra/docker/sandbox/docker-compose.yml",
    "infra/docker/sandbox/khatavani-sandbox-cert-renew.service",
    "infra/docker/sandbox/khatavani-sandbox-cert-renew.timer",
    "infra/docker/sandbox/nginx-acme.conf",
    "infra/docker/sandbox/nginx.conf",
    "infra/keycloak/khatavani-realm.json",
    "scripts/sandbox_certificate.py",
    "scripts/sandbox_cert_renewal.py",
    "scripts/sandbox_database.py",
    "scripts/sandbox_origin_dns.py",
    "scripts/sandbox_runtime_config.py",
)
MAX_FILE_BYTES = 1024 * 1024
MAX_ARCHIVE_BYTES = 5 * 1024 * 1024
MAX_UNCOMPRESSED_BYTES = 5 * 1024 * 1024


def source_file(root, name):
    source = root
    for part in PurePosixPath(name).parts:
        source = source / part
        if source.is_symlink():
            raise ValueError("Bundle source cannot contain symbolic links.")
    if not source.is_file() or source.stat().st_size > MAX_FILE_BYTES:
        raise ValueError("A required bundle file is missing or oversized.")
    content = source.read_bytes()
    if len(content) > MAX_FILE_BYTES:
        raise ValueError("A bundle file is oversized.")
    return content


def pack(root, archive):
    contents = {name: source_file(root, name) for name in FILES}
    fd = os.open(archive, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    try:
        with os.fdopen(fd, "wb") as output:
            with gzip.GzipFile(filename="", mode="wb", fileobj=output, mtime=0) as compressed:
                with tarfile.open(fileobj=compressed, mode="w", format=tarfile.USTAR_FORMAT) as tar:
                    for name, content in contents.items():
                        item = tarfile.TarInfo(name)
                        item.size = len(content)
                        item.mode = 0o644
                        item.uid = item.gid = item.mtime = 0
                        item.uname = item.gname = ""
                        tar.addfile(item, io.BytesIO(content))
    except (OSError, ValueError, tarfile.TarError):
        archive.unlink()
        raise


def extract(archive, expected_sha, destination):
    if not re.fullmatch(r"[a-f0-9]{64}", expected_sha):
        raise ValueError("Bundle checksum is invalid.")
    if archive.stat().st_size > MAX_ARCHIVE_BYTES:
        raise ValueError("Bundle archive is oversized.")
    content = archive.read_bytes()
    if len(content) > MAX_ARCHIVE_BYTES or hashlib.sha256(content).hexdigest() != expected_sha:
        raise ValueError("Bundle checksum or size is invalid.")

    with gzip.GzipFile(fileobj=io.BytesIO(content), mode="rb") as compressed:
        uncompressed = compressed.read(MAX_UNCOMPRESSED_BYTES + 1)
    if len(uncompressed) > MAX_UNCOMPRESSED_BYTES:
        raise ValueError("Bundle expands beyond the allowed size.")

    extracted = {}
    with tarfile.open(fileobj=io.BytesIO(uncompressed), mode="r:") as tar:
        for item in tar:
            if item.name not in FILES or item.name in extracted or not item.isfile():
                raise ValueError("Bundle contains an unexpected, duplicate, or non-regular file.")
            if item.size > MAX_FILE_BYTES:
                raise ValueError("Bundle contains an oversized file.")
            source = tar.extractfile(item)
            if source is None:
                raise ValueError("Bundle file content is unavailable.")
            data = source.read(MAX_FILE_BYTES + 1)
            if len(data) != item.size:
                raise ValueError("Bundle file content is invalid.")
            extracted[item.name] = data
    if set(extracted) != set(FILES):
        raise ValueError("Bundle is missing required files.")

    destination.mkdir(mode=0o700)
    for name in FILES:
        target = destination.joinpath(*PurePosixPath(name).parts)
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open("xb") as output:
            output.write(extracted[name])


def main():
    parser = argparse.ArgumentParser(description="Prepare or validate the sandbox runtime bundle.")
    commands = parser.add_subparsers(dest="action", required=True)
    create = commands.add_parser("pack")
    create.add_argument("--root", required=True, type=Path)
    create.add_argument("--archive", required=True, type=Path)
    unpack = commands.add_parser("extract")
    unpack.add_argument("--archive", required=True, type=Path)
    unpack.add_argument("--sha256", required=True)
    unpack.add_argument("--destination", required=True, type=Path)
    args = parser.parse_args()
    try:
        if args.action == "pack":
            pack(args.root, args.archive)
        else:
            extract(args.archive, args.sha256, args.destination)
    except (OSError, ValueError, EOFError, tarfile.TarError, zlib.error):
        print("Sandbox runtime bundle validation failed.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
