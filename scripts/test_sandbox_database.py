import copy
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, unquote, urlsplit

import sandbox_database as database
from test_sandbox_runtime_config import ENDPOINT, VALUES, payload


REPOSITORY = "123456789012.dkr.ecr.us-east-2.amazonaws.com/khatavani-api-sandbox"
IMAGE = REPOSITORY + "@sha256:" + "a" * 64
ADMIN_URL = VALUES["DATABASE_URL"].replace("synthetic:secret@", "sandbox_admin:admin-secret@")
MIGRATION_URL = VALUES["DATABASE_URL"].replace("synthetic:secret@", "migrator:" + "c" * 48 + "@")


def bootstrap_payload():
    result = payload()
    for item in result["Parameters"]:
        if item["Name"].endswith("/DATABASE_URL"):
            item["Value"] = VALUES["DATABASE_URL"].replace("synthetic:secret@", "synthetic:" + "a" * 48 + "@")
        elif item["Name"].endswith("/KEYCLOAK_DB_PASSWORD"):
            item["Value"] = "b" * 48
    return result


class SandboxDatabaseTest(unittest.TestCase):
    def test_bootstraps_fresh_database_with_separate_roles_and_private_passwords(self):
        response = subprocess.CompletedProcess([], 0, b"", b"")
        with tempfile.TemporaryDirectory() as directory:
            ca = Path(directory) / "ca.pem"
            ca.write_text("synthetic")
            with patch.dict(os.environ, {"DOCKER_HOST": "tcp://untrusted", "AWS_SECRET_ACCESS_KEY": "private"}), \
                    patch.object(database.subprocess, "run", return_value=response) as run:
                database.bootstrap_database(bootstrap_payload(), ENDPOINT, 5432, ADMIN_URL, MIGRATION_URL, REPOSITORY, IMAGE, ca)
        run.assert_called_once()
        command = run.call_args.args[0]
        self.assertEqual(command[:3], ["/usr/bin/docker", "--host", "unix:///var/run/docker.sock"])
        sql = run.call_args.kwargs["input"].decode()
        self.assertIn('CREATE ROLE "synthetic" LOGIN', sql)
        self.assertIn('CREATE ROLE "keycloak_synthetic" LOGIN', sql)
        self.assertIn('CREATE ROLE "migrator" LOGIN', sql)
        self.assertIn('GRANT CREATE ON DATABASE khatavani TO "migrator"', sql)
        self.assertNotIn('GRANT USAGE, CREATE ON SCHEMA public TO "synthetic"', sql)
        self.assertIn('CREATE SCHEMA keycloak AUTHORIZATION "keycloak_synthetic"', sql)
        self.assertIn("Sandbox database is not fresh", sql)
        self.assertIn("Sandbox database roles already exist", sql)
        self.assertIn("standard_conforming_strings = on", sql)
        self.assertNotIn("b" * 48, " ".join(command))
        self.assertNotIn("admin-secret", " ".join(command))
        self.assertEqual(run.call_args.kwargs["env"]["DATABASE_URL"], ADMIN_URL)
        self.assertNotIn("DOCKER_HOST", run.call_args.kwargs["env"])
        self.assertNotIn("AWS_SECRET_ACCESS_KEY", run.call_args.kwargs["env"])
        self.assertIn("BEGIN;", sql)
        self.assertIn("COMMIT;", sql)

    def test_bootstrap_rejects_bad_roles_targets_and_admin_before_running(self):
        bad_user = bootstrap_payload()
        next(item for item in bad_user["Parameters"] if item["Name"].endswith("DATABASE_URL"))["Value"] = \
            VALUES["DATABASE_URL"].replace("synthetic:secret@", "bad-name:" + "a" * 48 + "@")
        bad_password = bootstrap_payload()
        next(item for item in bad_password["Parameters"] if item["Name"].endswith("DATABASE_URL"))["Value"] = \
            VALUES["DATABASE_URL"].replace("synthetic:secret@", "synthetic:%0A@")
        injection = bootstrap_payload()
        next(item for item in injection["Parameters"] if item["Name"].endswith("/KEYCLOAK_DB_PASSWORD"))["Value"] = \
            "malicious'\\password"
        with tempfile.TemporaryDirectory() as directory:
            ca = Path(directory) / "ca.pem"
            ca.write_text("synthetic")
            cases = [
                (bad_user, ADMIN_URL),
                (bad_password, ADMIN_URL),
                (injection, ADMIN_URL),
                (bootstrap_payload(), VALUES["DATABASE_URL"]),
                (bootstrap_payload(), ADMIN_URL.replace(ENDPOINT, "other.test")),
            ]
            for case_payload, admin_url in cases:
                with self.subTest(admin_url=admin_url), patch.object(database.subprocess, "run") as run:
                    with self.assertRaises(ValueError):
                        database.bootstrap_database(case_payload, ENDPOINT, 5432, admin_url, MIGRATION_URL, REPOSITORY, IMAGE, ca)
                    run.assert_not_called()

    def test_bootstrap_failure_and_timeout_require_private_investigation(self):
        errors = [
            subprocess.CompletedProcess([], 1, b"", b"private details"),
            subprocess.TimeoutExpired("docker", 900),
        ]
        with tempfile.TemporaryDirectory() as directory:
            ca = Path(directory) / "ca.pem"
            ca.write_text("synthetic")
            for error in errors:
                run_args = {"side_effect": error} if isinstance(error, Exception) else {"return_value": error}
                with self.subTest(error=type(error).__name__), patch.object(database.subprocess, "run", **run_args):
                    with self.assertRaises(ValueError) as caught:
                        database.bootstrap_database(bootstrap_payload(), ENDPOINT, 5432, ADMIN_URL, MIGRATION_URL, REPOSITORY, IMAGE, ca)
                    self.assertNotIn("private details", str(caught.exception))

    def test_runs_schema_setup_then_migrations_with_private_verified_connections(self):
        response = subprocess.CompletedProcess([], 0, b"", b"")
        with tempfile.TemporaryDirectory() as directory:
            ca = Path(directory) / "ca.pem"
            ca.write_text("synthetic")
            with patch.object(database.subprocess, "run", return_value=response) as run:
                database.prepare_database(payload(), ENDPOINT, 5432, MIGRATION_URL, REPOSITORY, IMAGE, ca)

            self.assertEqual(run.call_count, 3)
            schema, migration, grants = run.call_args_list
            command = schema.args[0]
            self.assertIn(IMAGE, command)
            self.assertIn("--env", command)
            self.assertIn("DATABASE_URL", command)
            self.assertNotIn(VALUES["KEYCLOAK_DB_PASSWORD"], " ".join(command))
            self.assertEqual(schema.kwargs["input"], database.KEYCLOAK_SCHEMA_SQL.encode())
            self.assertIn(b"nspowner", schema.kwargs["input"])
            connection = urlsplit(schema.kwargs["env"]["DATABASE_URL"])
            self.assertEqual(unquote(connection.username), VALUES["KEYCLOAK_DB_USERNAME"])
            self.assertEqual(unquote(connection.password), VALUES["KEYCLOAK_DB_PASSWORD"])
            self.assertEqual(connection.hostname, ENDPOINT)
            self.assertEqual(parse_qs(connection.query)["sslaccept"], ["strict"])
            self.assertEqual(migration.kwargs["env"]["DATABASE_URL"], MIGRATION_URL)
            self.assertEqual(migration.args[0][-4:], [
                "migrate", "deploy", "--schema", "services/api/prisma/schema.prisma",
            ])
            self.assertEqual(grants.kwargs["env"]["DATABASE_URL"], MIGRATION_URL)
            self.assertIn(b"_prisma_migrations", grants.kwargs["input"])
            self.assertIn(b"not owned by the migration role", grants.kwargs["input"])

    def test_rejects_unverified_targets_before_running_containers(self):
        with tempfile.TemporaryDirectory() as directory:
            ca = Path(directory) / "ca.pem"
            ca.write_text("synthetic")
            bad = copy.deepcopy(payload())
            bad["Parameters"][0]["Value"] = bad["Parameters"][0]["Value"].replace(ENDPOINT, "other.test")
            shared_user = payload()
            next(
                item for item in shared_user["Parameters"]
                if item["Name"] == database.config.PREFIX + "KEYCLOAK_DB_USERNAME"
            )["Value"] = "synthetic"
            cases = [
                (bad, REPOSITORY, IMAGE, ca),
                (shared_user, REPOSITORY, IMAGE, ca),
                (payload(), REPOSITORY, IMAGE.replace("@sha256:", ":latest"), ca),
                (payload(), REPOSITORY, IMAGE.replace("123456789012", "123456789013"), ca),
                (payload(), REPOSITORY, IMAGE, Path(directory) / "missing"),
            ]
            for case_payload, repository, image, cert in cases:
                with self.subTest(image=image, cert=cert), patch.object(database.subprocess, "run") as run:
                    with self.assertRaises((ValueError, OSError)):
                        database.prepare_database(case_payload, ENDPOINT, 5432, MIGRATION_URL, repository, image, cert)
                    run.assert_not_called()

    def test_stops_on_schema_failure_and_redacts_command_output(self):
        result = subprocess.CompletedProcess([], 1, b"private-stdout", b"private-stderr")
        with tempfile.TemporaryDirectory() as directory:
            ca = Path(directory) / "ca.pem"
            ca.write_text("synthetic")
            with patch.object(database.subprocess, "run", return_value=result) as run:
                with self.assertRaisesRegex(ValueError, "Sandbox Keycloak schema setup failed") as error:
                    database.prepare_database(payload(), ENDPOINT, 5432, MIGRATION_URL, REPOSITORY, IMAGE, ca)
            self.assertEqual(
                str(error.exception),
                "Sandbox Keycloak schema setup failed; inspect the target privately.",
            )
            self.assertEqual(run.call_count, 1)

    def test_timeout_warns_that_the_database_command_may_still_run(self):
        with tempfile.TemporaryDirectory() as directory:
            ca = Path(directory) / "ca.pem"
            ca.write_text("synthetic")
            with patch.object(database.subprocess, "run", side_effect=subprocess.TimeoutExpired("docker", 900)):
                with self.assertRaisesRegex(ValueError, "may still be running"):
                    database.prepare_database(payload(), ENDPOINT, 5432, MIGRATION_URL, REPOSITORY, IMAGE, ca)

    def test_reports_migration_failure_separately(self):
        responses = [
            subprocess.CompletedProcess([], 0, b"", b""),
            subprocess.CompletedProcess([], 1, b"", b"private details"),
        ]
        with tempfile.TemporaryDirectory() as directory:
            ca = Path(directory) / "ca.pem"
            ca.write_text("synthetic")
            with patch.object(database.subprocess, "run", side_effect=responses):
                with self.assertRaisesRegex(ValueError, "Sandbox Prisma migration failed") as error:
                    database.prepare_database(payload(), ENDPOINT, 5432, MIGRATION_URL, REPOSITORY, IMAGE, ca)
            self.assertNotIn("private details", str(error.exception))

    def test_rejects_migration_user_shared_with_runtime_or_keycloak(self):
        keycloak_url = VALUES["DATABASE_URL"].replace("synthetic:secret@", "keycloak_synthetic:secret@")
        for migration_url in (VALUES["DATABASE_URL"], keycloak_url, MIGRATION_URL.replace(ENDPOINT, "other.test")):
            with self.subTest(migration_url=migration_url), patch.object(database.subprocess, "run") as run:
                with self.assertRaises(ValueError):
                    database.prepare_database(payload(), ENDPOINT, 5432, migration_url, REPOSITORY, IMAGE, "unused")
                run.assert_not_called()
        with patch.object(database.subprocess, "run") as run:
            with self.assertRaises(ValueError):
                database.bootstrap_database(bootstrap_payload(), ENDPOINT, 5432, MIGRATION_URL, MIGRATION_URL, REPOSITORY, IMAGE, "unused")
            run.assert_not_called()

    def test_reports_grant_failure_without_exposing_output(self):
        responses = [
            subprocess.CompletedProcess([], 0, b"", b""),
            subprocess.CompletedProcess([], 0, b"", b""),
            subprocess.CompletedProcess([], 1, b"", b"private details"),
        ]
        with tempfile.TemporaryDirectory() as directory:
            ca = Path(directory) / "ca.pem"
            ca.write_text("synthetic")
            with patch.object(database.subprocess, "run", side_effect=responses):
                with self.assertRaisesRegex(ValueError, "Sandbox API database grants failed") as error:
                    database.prepare_database(payload(), ENDPOINT, 5432, MIGRATION_URL, REPOSITORY, IMAGE, ca)
            self.assertNotIn("private details", str(error.exception))


if __name__ == "__main__":
    unittest.main()
