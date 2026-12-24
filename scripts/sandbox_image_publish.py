#!/usr/bin/env python3
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile


REGION = "us-east-2"
IMAGE_NAME = "sandbox-api-image.tar.gz"
SHA = re.compile(r"sha256:[0-9a-f]{64}\Z")
ROLE = re.compile(r"arn:aws:iam::([0-9]{12}):role/(?:[A-Za-z0-9+=,.@_-]+/)*([A-Za-z0-9+=,.@_-]+)\Z")


class RoleSecurityError(ValueError):
    pass


def command(args, *, env=None, data=None):
    try:
        result = subprocess.run(
            args, input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            env=env, check=False, timeout=900,
        )
    except subprocess.TimeoutExpired as error:
        raise ValueError(f"{args[0]} command timed out.") from error
    if result.returncode != 0:
        raise ValueError(f"{args[0]} command failed.")
    return result.stdout


def checked_json(data):
    try:
        return json.loads(data)
    except (ValueError, UnicodeDecodeError) as error:
        raise ValueError("A command returned invalid JSON.") from error


def verify_inputs(role, repository, commit, run_id, attempt, archive, checksum, image_id):
    match = ROLE.fullmatch(role)
    if match is None:
        raise ValueError("Invalid sandbox deployment role.")
    account, role_name = match.groups()
    expected_repository = f"{account}.dkr.ecr.{REGION}.amazonaws.com/khatavani-api-sandbox"
    if repository != expected_repository:
        raise ValueError("Image repository does not match the sandbox role and region.")
    if not re.fullmatch(r"[0-9a-f]{40}", commit) or not re.fullmatch(r"[0-9]+", run_id) \
            or not re.fullmatch(r"[1-9][0-9]*", attempt):
        raise ValueError("Invalid workflow identity.")
    if archive.name != IMAGE_NAME:
        raise ValueError("Unexpected image archive name.")
    expected = checksum.read_text(encoding="utf-8").strip().split()
    if len(expected) != 2 or expected[1] != IMAGE_NAME or not re.fullmatch(r"[0-9a-f]{64}", expected[0]):
        raise ValueError("Invalid image archive checksum file.")
    digest = hashlib.sha256()
    with archive.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    if digest.hexdigest() != expected[0]:
        raise ValueError("Image archive checksum mismatch.")
    local_id = image_id.read_text(encoding="utf-8").strip()
    if not SHA.fullmatch(local_id):
        raise ValueError("Invalid tested image ID.")
    return account, role_name, local_id


def publish(args):
    account, role_name, local_id = verify_inputs(
        args.role, args.repository, args.commit, args.run_id, args.attempt,
        args.archive, args.checksum, args.image_id,
    )
    try:
        identity = checked_json(command([
            "aws", "sts", "get-caller-identity", "--region", REGION, "--output", "json", "--no-cli-pager",
        ]))
    except (OSError, ValueError) as error:
        raise RoleSecurityError("AWS deployment identity could not be verified.") from error
    expected_prefix = f"arn:aws:sts::{account}:assumed-role/{role_name}/"
    if not isinstance(identity, dict) or identity.get("Account") != account \
            or not isinstance(identity.get("Arn"), str) \
            or not identity["Arn"].startswith(expected_prefix) \
            or identity["Arn"] == expected_prefix:
        raise RoleSecurityError("AWS identity does not match the sandbox deployment role.")
    try:
        role_response = checked_json(command([
            "aws", "iam", "get-role", "--role-name", role_name,
            "--region", REGION, "--output", "json", "--no-cli-pager",
        ]))
    except (OSError, ValueError) as error:
        raise RoleSecurityError("AWS deployment role could not be verified.") from error
    role = role_response.get("Role") if isinstance(role_response, dict) else None
    role_id = role.get("RoleId") if isinstance(role, dict) else None
    session_name = identity["Arn"][len(expected_prefix):]
    if not isinstance(role, dict) or role.get("Arn") != args.role \
            or not isinstance(role_id, str) or not re.fullmatch(r"[A-Za-z0-9_]{16,128}", role_id) \
            or identity.get("UserId") != f"{role_id}:{session_name}":
        raise RoleSecurityError("AWS role metadata does not match the active deployment session.")

    image = f"khatavani-api:{args.commit}"
    command(["docker", "image", "load", "--input", str(args.archive)])
    details = checked_json(command(["docker", "image", "inspect", image]))
    if not isinstance(details, list) or len(details) != 1 or not isinstance(details[0], dict):
        raise ValueError("Loaded image metadata is invalid.")
    loaded = details[0]
    config = loaded.get("Config")
    labels = config.get("Labels") if isinstance(config, dict) else None
    if loaded.get("Id") != local_id or not isinstance(labels, dict) \
            or labels.get("org.opencontainers.image.revision") != args.commit:
        raise ValueError("Loaded image does not match the tested image and commit.")

    registry = args.repository.split("/", 1)[0]
    tag = f"{args.repository}:run-{args.run_id}-{args.attempt}"
    auth_dir = Path(tempfile.mkdtemp(prefix="khatavani-ecr-auth-"))
    env = os.environ.copy()
    env["DOCKER_CONFIG"] = str(auth_dir)
    try:
        password = command(["aws", "ecr", "get-login-password", "--region", REGION])
        command(["docker", "login", "--username", "AWS", "--password-stdin", registry], env=env, data=password)
        command(["docker", "image", "tag", image, tag], env=env)
        push_output = command(["docker", "image", "push", tag], env=env).decode("utf-8")
        matches = re.findall(r"\bdigest:\s*(sha256:[0-9a-f]{64})\s+size:\s*[0-9]+", push_output)
        if len(matches) != 1:
            raise ValueError("Image push did not return one immutable digest.")
        digest = matches[0]
        result = checked_json(command([
            "aws", "ecr", "describe-images", "--region", REGION,
            "--repository-name", "khatavani-api-sandbox", "--image-ids", f"imageDigest={digest}",
            "--output", "json", "--no-cli-pager",
        ]))
        images = result.get("imageDetails") if isinstance(result, dict) else None
        if not isinstance(images, list) or len(images) != 1 or not isinstance(images[0], dict) \
                or images[0].get("imageDigest") != digest:
            raise ValueError("Published image digest could not be verified.")
        return f"{args.repository}@{digest}"
    finally:
        config_path = auth_dir / "config.json"
        if config_path.exists():
            config_path.unlink()
        auth_dir.rmdir()


def main():
    parser = argparse.ArgumentParser(description="Publish the already-tested sandbox image.")
    for name in ("role", "repository", "commit", "run-id", "attempt"):
        parser.add_argument(f"--{name}", required=True)
    for name in ("archive", "checksum", "image-id", "output"):
        parser.add_argument(f"--{name}", required=True, type=Path)
    args = parser.parse_args()
    try:
        fd = os.open(args.output, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        try:
            with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as output:
                output.write(publish(args) + "\n")
        except (OSError, ValueError, UnicodeDecodeError):
            args.output.unlink()
            raise
    except RoleSecurityError:
        print("Security risk: sandbox deployment role identity could not be verified; publication blocked.", file=sys.stderr)
        return 1
    except (OSError, ValueError, UnicodeDecodeError):
        print("Sandbox image publication failed; verify the protected role, artifact and ECR access.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
