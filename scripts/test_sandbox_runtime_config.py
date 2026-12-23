import copy
import os
import tempfile
import unittest
from pathlib import Path

import sandbox_runtime_config as config


ENDPOINT = "synthetic.example.test"
VALUES = {
    "DATABASE_URL": "postgresql://synthetic:secret@synthetic.example.test:5432/khatavani?schema=public&sslmode=require&sslaccept=strict&sslrootcert=/run/khatavani-rds/ca.pem",
    "KEYCLOAK_DB_URL": "jdbc:postgresql://synthetic.example.test:5432/khatavani?currentSchema=keycloak&sslmode=verify-full&sslrootcert=/run/khatavani-rds/ca.pem",
    "KEYCLOAK_DB_USERNAME": "synthetic",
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


if __name__ == "__main__":
    unittest.main()
