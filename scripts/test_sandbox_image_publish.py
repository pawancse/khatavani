import argparse
from contextlib import redirect_stderr
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import sandbox_image_publish as publish


ACCOUNT = "000000000000"
ROLE = f"arn:aws:iam::{ACCOUNT}:role/sandbox/deploy"
ROLE_ID = "synthetic_role_id_001"
REPOSITORY = f"{ACCOUNT}.dkr.ecr.us-east-2.amazonaws.com/khatavani-api-sandbox"
COMMIT = "a" * 40
IMAGE_ID = "sha256:" + "b" * 64
DIGEST = "sha256:" + "c" * 64


class SandboxImagePublishTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        root = Path(self.directory.name)
        self.archive = root / publish.IMAGE_NAME
        self.archive.write_bytes(b"synthetic image archive")
        self.checksum = root / "archive.sha256"
        self.checksum.write_text(
            hashlib.sha256(self.archive.read_bytes()).hexdigest() + "  " + publish.IMAGE_NAME + "\n"
        )
        self.image_id = root / "image.id"
        self.image_id.write_text(IMAGE_ID + "\n")
        self.args = argparse.Namespace(
            role=ROLE, repository=REPOSITORY, commit=COMMIT, run_id="123",
            attempt="1", archive=self.archive, checksum=self.checksum, image_id=self.image_id,
        )
        self.calls = []
        self.identity = {
            "Account": ACCOUNT,
            "Arn": f"arn:aws:sts::{ACCOUNT}:assumed-role/deploy/session",
            "UserId": f"{ROLE_ID}:session",
        }
        self.role = {"Role": {"Arn": ROLE, "RoleId": ROLE_ID}}
        self.loaded = [{"Id": IMAGE_ID, "Config": {"Labels": {"org.opencontainers.image.revision": COMMIT}}}]
        self.push_output = f"run-123-1: digest: {DIGEST} size: 100\n".encode()
        self.ecr = {"imageDetails": [{"imageDigest": DIGEST}]}

    def fake_command(self, args, **kwargs):
        self.calls.append(args)
        if args[:2] == ["aws", "sts"]:
            return json.dumps(self.identity).encode()
        if args[:3] == ["aws", "iam", "get-role"]:
            return json.dumps(self.role).encode()
        if args[:3] == ["docker", "image", "inspect"]:
            return json.dumps(self.loaded).encode()
        if args[:3] == ["docker", "image", "push"]:
            return self.push_output
        if args[:3] == ["aws", "ecr", "describe-images"]:
            return json.dumps(self.ecr).encode()
        if args[:3] == ["aws", "ecr", "get-login-password"]:
            return b"synthetic-password"
        if args[:2] == ["docker", "login"]:
            self.assertEqual(kwargs["data"], b"synthetic-password")
        return b""

    def test_publishes_only_the_verified_image_by_returned_digest(self):
        with patch.object(publish, "command", side_effect=self.fake_command):
            result = publish.publish(self.args)
        self.assertEqual(result, f"{REPOSITORY}@{DIGEST}")
        self.assertIn(["docker", "image", "tag", f"khatavani-api:{COMMIT}", f"{REPOSITORY}:run-123-1"], self.calls)
        self.assertTrue(any(call[:3] == ["aws", "ecr", "describe-images"] for call in self.calls))

    def test_rejects_bad_artifact_and_repository_before_any_command(self):
        with patch.object(publish, "command", side_effect=self.fake_command):
            self.archive.write_bytes(b"modified")
            with self.assertRaises(ValueError):
                publish.publish(self.args)
            self.assertEqual(self.calls, [])
        self.args.repository = REPOSITORY + "-other"
        with self.assertRaises(ValueError):
            publish.publish(self.args)

    def test_rejects_wrong_role_and_wrong_loaded_image_before_push(self):
        self.identity["Arn"] = f"arn:aws:sts::{ACCOUNT}:assumed-role/other/session"
        with patch.object(publish, "command", side_effect=self.fake_command):
            with self.assertRaises(ValueError):
                publish.publish(self.args)
        self.assertFalse(any(call[:3] == ["docker", "image", "push"] for call in self.calls))

        self.calls.clear()
        self.identity["Arn"] = f"arn:aws:sts::{ACCOUNT}:assumed-role/deploy/session"
        self.loaded[0]["Config"]["Labels"]["org.opencontainers.image.revision"] = "d" * 40
        with patch.object(publish, "command", side_effect=self.fake_command):
            with self.assertRaises(ValueError):
                publish.publish(self.args)
        self.assertFalse(any(call[:3] == ["docker", "image", "push"] for call in self.calls))

    def test_rejects_missing_or_unverified_push_digest(self):
        self.push_output = b"no digest"
        with patch.object(publish, "command", side_effect=self.fake_command):
            with self.assertRaises(ValueError):
                publish.publish(self.args)
        self.push_output = f"digest: {DIGEST} size: 100".encode()
        self.ecr = {"imageDetails": []}
        with patch.object(publish, "command", side_effect=self.fake_command):
            with self.assertRaises(ValueError):
                publish.publish(self.args)

    def test_rejects_role_path_and_session_id_mismatches_before_loading_image(self):
        for role, identity in (
            ({"Role": {"Arn": f"arn:aws:iam::{ACCOUNT}:role/other/deploy", "RoleId": ROLE_ID}}, self.identity),
            (self.role, {**self.identity, "UserId": "different_synthetic_role_id:session"}),
            (self.role, {**self.identity, "UserId": f"{ROLE_ID}:different-session"}),
        ):
            with self.subTest(role=role, identity=identity):
                self.calls.clear()
                self.role = role
                self.identity = identity
                with patch.object(publish, "command", side_effect=self.fake_command):
                    with self.assertRaises(ValueError):
                        publish.publish(self.args)
                self.assertFalse(any(call[:3] == ["docker", "image", "load"] for call in self.calls))
            self.role = {"Role": {"Arn": ROLE, "RoleId": ROLE_ID}}
            self.identity = {
                "Account": ACCOUNT,
                "Arn": f"arn:aws:sts::{ACCOUNT}:assumed-role/deploy/session",
                "UserId": f"{ROLE_ID}:session",
            }

    def test_denied_role_inspection_blocks_image_loading(self):
        def denied(args, **kwargs):
            if args[:3] == ["aws", "iam", "get-role"]:
                raise ValueError("Access denied.")
            return self.fake_command(args, **kwargs)

        with patch.object(publish, "command", side_effect=denied):
            with self.assertRaises(publish.RoleSecurityError):
                publish.publish(self.args)
        self.assertFalse(any(call[:3] == ["docker", "image", "load"] for call in self.calls))

    def test_role_failure_is_reported_as_security_risk(self):
        output = Path(self.directory.name) / "output"
        arguments = [
            "publish", "--role", ROLE, "--repository", REPOSITORY, "--commit", COMMIT,
            "--run-id", "123", "--attempt", "1", "--archive", str(self.archive),
            "--checksum", str(self.checksum), "--image-id", str(self.image_id),
            "--output", str(output),
        ]
        stderr = io.StringIO()
        with patch("sys.argv", arguments), patch.object(
            publish, "publish", side_effect=publish.RoleSecurityError("unverified")
        ), redirect_stderr(stderr):
            self.assertEqual(publish.main(), 1)
        self.assertIn("Security risk", stderr.getvalue())
        self.assertFalse(output.exists())

    def test_existing_output_fails_before_publication(self):
        output = Path(self.directory.name) / "output"
        output.write_text("existing")
        arguments = [
            "publish", "--role", ROLE, "--repository", REPOSITORY, "--commit", COMMIT,
            "--run-id", "123", "--attempt", "1", "--archive", str(self.archive),
            "--checksum", str(self.checksum), "--image-id", str(self.image_id),
            "--output", str(output),
        ]
        with patch("sys.argv", arguments), patch.object(publish, "publish") as execute, redirect_stderr(io.StringIO()):
            self.assertEqual(publish.main(), 1)
            execute.assert_not_called()
        self.assertEqual(output.read_text(), "existing")


if __name__ == "__main__":
    unittest.main()
