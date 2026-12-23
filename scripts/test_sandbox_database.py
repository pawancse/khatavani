import copy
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


class SandboxDatabaseTest(unittest.TestCase):
    def test_runs_schema_setup_then_migrations_with_private_verified_connections(self):
        response = subprocess.CompletedProcess([], 0, b"", b"")
        with tempfile.TemporaryDirectory() as directory:
            ca = Path(directory) / "ca.pem"
            ca.write_text("synthetic")
            with patch.object(database.subprocess, "run", return_value=response) as run:
                database.prepare_database(payload(), ENDPOINT, 5432, REPOSITORY, IMAGE, ca)

            self.assertEqual(run.call_count, 2)
            schema, migration = run.call_args_list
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
            self.assertEqual(migration.kwargs["env"]["DATABASE_URL"], VALUES["DATABASE_URL"])
            self.assertEqual(migration.args[0][-4:], [
                "migrate", "deploy", "--schema", "services/api/prisma/schema.prisma",
            ])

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
                        database.prepare_database(case_payload, ENDPOINT, 5432, repository, image, cert)
                    run.assert_not_called()

    def test_stops_on_schema_failure_and_redacts_command_output(self):
        result = subprocess.CompletedProcess([], 1, b"private-stdout", b"private-stderr")
        with tempfile.TemporaryDirectory() as directory:
            ca = Path(directory) / "ca.pem"
            ca.write_text("synthetic")
            with patch.object(database.subprocess, "run", return_value=result) as run:
                with self.assertRaisesRegex(ValueError, "Sandbox Keycloak schema setup failed") as error:
                    database.prepare_database(payload(), ENDPOINT, 5432, REPOSITORY, IMAGE, ca)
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
                    database.prepare_database(payload(), ENDPOINT, 5432, REPOSITORY, IMAGE, ca)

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
                    database.prepare_database(payload(), ENDPOINT, 5432, REPOSITORY, IMAGE, ca)
            self.assertNotIn("private details", str(error.exception))


if __name__ == "__main__":
    unittest.main()
