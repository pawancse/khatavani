import io
import json
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import sandbox_json_field as json_field


class SandboxJsonFieldTest(unittest.TestCase):
    def test_prints_only_the_requested_field(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "resources.json"
            path.write_text(json.dumps({"instanceId": "i-synthetic", "other": "secret"}))
            self.assertEqual(json_field.read_field(str(path), "instanceId"), "i-synthetic")

    def test_rejects_missing_non_string_or_empty_field(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "resources.json"
            path.write_text(json.dumps({"instanceId": "", "count": 1}))
            for field in ("instanceId", "count", "missing"):
                with self.subTest(field=field), self.assertRaises(ValueError):
                    json_field.read_field(str(path), field)

    def test_rejects_non_object_payload(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "resources.json"
            path.write_text(json.dumps(["not", "an", "object"]))
            with self.assertRaises(ValueError):
                json_field.read_field(str(path), "instanceId")

    def test_cli_prints_field_and_fails_closed_on_invalid_input(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "resources.json"
            path.write_text(json.dumps({"repositoryUri": "example.invalid/repo", "secret": "private"}))

            stdout = io.StringIO()
            with patch("sys.argv", ["sandbox_json_field.py", str(path), "repositoryUri"]), redirect_stdout(stdout):
                self.assertEqual(json_field.main(), 0)
            self.assertEqual(stdout.getvalue().strip(), "example.invalid/repo")

            stderr = io.StringIO()
            with patch("sys.argv", ["sandbox_json_field.py", str(path), "missing"]), redirect_stderr(stderr):
                self.assertEqual(json_field.main(), 1)
            self.assertNotIn("private", stderr.getvalue())

            with patch("sys.argv", ["sandbox_json_field.py", str(path)]):
                self.assertEqual(json_field.main(), 1)


if __name__ == "__main__":
    unittest.main()
