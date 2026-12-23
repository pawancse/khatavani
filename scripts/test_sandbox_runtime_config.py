import copy
import io
import json
import os
import subprocess
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch

import sandbox_runtime_config as config


ENDPOINT = "synthetic.example.test"
VALUES = {
    "DATABASE_URL": "postgresql://synthetic:secret@synthetic.example.test:5432/khatavani?schema=public&sslmode=require&sslaccept=strict&sslrootcert=/run/khatavani-rds/ca.pem",
    "KEYCLOAK_DB_URL": "jdbc:postgresql://synthetic.example.test:5432/khatavani?currentSchema=keycloak&sslmode=verify-full&sslrootcert=/run/khatavani-rds/ca.pem",
    "KEYCLOAK_DB_USERNAME": "keycloak_synthetic",
    "KEYCLOAK_DB_PASSWORD": "quote\"and\\backslash'and$dollar",
    "KEYCLOAK_ADMIN": "synthetic",
    "KEYCLOAK_ADMIN_PASSWORD": "synthetic",
    "GRAFANA_ADMIN_USER": "synthetic",
    "GRAFANA_ADMIN_PASSWORD": "synthetic",
}


def payload():
    return {
        "Parameters": [
            {"Name": config.PREFIX + key, "Type": "SecureString", "Value": value}
            for key, value in VALUES.items()
        ],
        "InvalidParameters": [],
    }


class SandboxRuntimeConfigTest(unittest.TestCase):
    def test_valid_parameters_write_private_exclusive_env_file(self):
        values = config.parse_parameters(payload(), ENDPOINT, 5432)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "runtime.env"
            config.write_env_file(path, values)
            content = path.read_text()
            self.assertIn('KEYCLOAK_DB_PASSWORD="quote\\"and\\\\backslash\'and$$dollar"\n', content)
            if os.name != "nt":
                self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            with self.assertRaises(FileExistsError):
                config.write_env_file(path, values)

    def test_rejects_missing_duplicate_wrong_path_and_nonsecure_values(self):
        examples = []
        missing = payload()
        missing["Parameters"].pop()
        examples.append(missing)
        duplicate = payload()
        duplicate["Parameters"].append(copy.deepcopy(duplicate["Parameters"][0]))
        examples.append(duplicate)
        wrong_path = payload()
        wrong_path["Parameters"][0]["Name"] = "/khatavani/dev/runtime/DATABASE_URL"
        examples.append(wrong_path)
        nonsecure = payload()
        nonsecure["Parameters"][0]["Type"] = "String"
        examples.append(nonsecure)
        invalid = payload()
        invalid["InvalidParameters"] = ["missing"]
        examples.append(invalid)
        invalid_shape = payload()
        del invalid_shape["InvalidParameters"]
        examples.append(invalid_shape)
        for example in examples:
            with self.subTest(example=example):
                with self.assertRaises(ValueError):
                    config.parse_parameters(example, ENDPOINT, 5432)

    def test_rejects_wrong_database_and_schema_or_multiline_values(self):
        cases = [
            ("DATABASE_URL", "postgresql://u:p@other.example:5432/khatavani"),
            ("DATABASE_URL", "postgresql://u:p@synthetic.example.test:5432/khatavani?schema=keycloak"),
            ("KEYCLOAK_DB_URL", "jdbc:postgresql://synthetic.example.test:5432/khatavani?currentSchema=public"),
            ("KEYCLOAK_DB_URL", "jdbc:postgresql://u:p@synthetic.example.test:5432/khatavani?currentSchema=keycloak"),
            ("GRAFANA_ADMIN_PASSWORD", "line1\nline2"),
            ("DATABASE_URL", VALUES["DATABASE_URL"] + "&host=/tmp"),
            ("DATABASE_URL", VALUES["DATABASE_URL"].replace("sslmode=require", "sslmode=disable")),
            ("KEYCLOAK_DB_URL", VALUES["KEYCLOAK_DB_URL"] + "&options=-csearch_path=public"),
        ]
        for key, value in cases:
            example = payload()
            next(item for item in example["Parameters"] if item["Name"] == config.PREFIX + key)["Value"] = value
            with self.subTest(key=key):
                with self.assertRaises(ValueError):
                    config.parse_parameters(example, ENDPOINT, 5432)

    def test_rejects_same_api_and_keycloak_database_user_including_encoded_url(self):
        for username in ("synthetic", "%73ynthetic"):
            example = payload()
            api = next(item for item in example["Parameters"] if item["Name"] == config.PREFIX + "DATABASE_URL")
            api["Value"] = VALUES["DATABASE_URL"].replace("synthetic:secret@", f"{username}:secret@")
            keycloak = next(
                item for item in example["Parameters"] if item["Name"] == config.PREFIX + "KEYCLOAK_DB_USERNAME"
            )
            keycloak["Value"] = "synthetic"
            with self.subTest(username=username), self.assertRaisesRegex(ValueError, "separate database user"):
                config.parse_parameters(example, ENDPOINT, 5432)

    def test_ssm_fetch_uses_only_fixed_sandbox_parameters_and_writes_privately(self):
        response = subprocess.CompletedProcess([], 0, json.dumps(payload()).encode(), b"")
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "runtime.env"
            args = [
                "sandbox_runtime_config.py", "--expected-endpoint", ENDPOINT,
                "--expected-port", "5432", "--output", str(path), "--from-ssm",
            ]
            stdout, stderr = io.StringIO(), io.StringIO()
            with patch.object(config.sys, "argv", args), \
                    patch.object(config.subprocess, "run", return_value=response) as run, \
                    redirect_stdout(stdout), redirect_stderr(stderr):
                self.assertEqual(config.main(), 0)
            command = run.call_args.args[0]
            self.assertEqual(command[:5], ["aws", "ssm", "get-parameters", "--region", "us-east-2"])
            self.assertEqual(command[5], "--names")
            self.assertEqual(command[6:6 + len(config.REQUIRED)], [
                config.PREFIX + name for name in config.REQUIRED
            ])
            self.assertIn("--with-decryption", command)
            self.assertEqual(stdout.getvalue(), "")
            self.assertEqual(stderr.getvalue(), "")
            self.assertIn('KEYCLOAK_DB_PASSWORD=', path.read_text())
            if os.name != "nt":
                self.assertEqual(path.stat().st_mode & 0o777, 0o600)

    def test_ssm_failure_does_not_expose_command_output_or_create_file(self):
        examples = [
            subprocess.CompletedProcess([], 1, b"private-stdout", b"private-stderr"),
            subprocess.CompletedProcess([], 0, b"invalid json containing private-data", b""),
            subprocess.TimeoutExpired(["aws"], 90),
            FileNotFoundError("private command path"),
        ]
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "runtime.env"
            args = [
                "sandbox_runtime_config.py", "--expected-endpoint", ENDPOINT,
                "--expected-port", "5432", "--output", str(path), "--from-ssm",
            ]
            for example in examples:
                stderr = io.StringIO()
                run_args = {"side_effect": example} if isinstance(example, Exception) else {"return_value": example}
                with self.subTest(example=type(example).__name__), \
                        patch.object(config.sys, "argv", args), \
                        patch.object(config.subprocess, "run", **run_args), \
                        redirect_stderr(stderr):
                    self.assertEqual(config.main(), 1)
                self.assertEqual(
                    stderr.getvalue(),
                    "Sandbox runtime parameter retrieval failed; check SSM access and availability.\n",
                )
                self.assertFalse(path.exists())


if __name__ == "__main__":
    unittest.main()
