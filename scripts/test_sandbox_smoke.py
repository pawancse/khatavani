import io
import json
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch

import sandbox_smoke as smoke


def responses():
    return {
        (smoke.API_HOST, "/api/v1/health"): (200, b'{"status":"ok"}'),
        (smoke.API_HOST, "/auth/realms/khatavani/.well-known/openid-configuration"): (
            200, json.dumps({"issuer": smoke.ISSUER}).encode(),
        ),
        (smoke.API_HOST, "/api/docs-json"): (200, b'{"info":{"title":"Khatavani API"}}'),
        (smoke.API_HOST, "/api/v1/auth/me"): (401, b""),
        (smoke.API_HOST, "/auth/admin"): (404, b""),
        (smoke.API_HOST, "/auth/admin/realms"): (404, b""),
        (smoke.API_HOST, "/grafana/"): (404, b""),
        (smoke.DOCS_HOST, "/dev/docs/"): (200, b"<html>Khatavani</html>"),
    }


class SandboxSmokeTest(unittest.TestCase):
    def test_checks_expected_https_routes_and_access_boundaries(self):
        expected = responses()
        calls = []

        def fetch(host, path):
            calls.append((host, path))
            return expected[(host, path)]

        smoke.smoke(fetch)
        self.assertEqual(calls, list(expected))

    def test_rejects_unhealthy_wrong_issuer_redirects_and_exposed_routes(self):
        health = (smoke.API_HOST, "/api/v1/health")
        issuer = (smoke.API_HOST, "/auth/realms/khatavani/.well-known/openid-configuration")
        cases = [
            (health, (200, b'{"status":"error"}')),
            (health, (200, b"invalid")),
            (issuer, (200, b'{"issuer":"https://other.example"}')),
            ((smoke.API_HOST, "/api/docs-json"), (200, b'{"info":{"title":"other"}}')),
            ((smoke.API_HOST, "/api/v1/auth/me"), (200, b"private")),
            ((smoke.API_HOST, "/auth/admin"), (302, b"")),
            ((smoke.API_HOST, "/auth/admin/realms"), (200, b"")),
            ((smoke.API_HOST, "/grafana/"), (200, b"")),
            ((smoke.DOCS_HOST, "/dev/docs/"), (200, b"other site")),
        ]
        for key, value in cases:
            example = responses()
            example[key] = value
            with self.subTest(endpoint=key), self.assertRaises(ValueError):
                smoke.smoke(lambda host, path: example[(host, path)])

    def test_network_failure_does_not_log_private_error_or_response(self):
        stdout, stderr = io.StringIO(), io.StringIO()
        with patch.object(smoke, "smoke", side_effect=OSError("private detail")), \
                redirect_stdout(stdout), redirect_stderr(stderr):
            self.assertEqual(smoke.main(), 1)
        self.assertNotIn("private detail", stdout.getvalue() + stderr.getvalue())
        self.assertIn("failed", stderr.getvalue())

    def test_fetch_uses_verified_https_without_following_redirects_and_limits_response(self):
        response = unittest.mock.Mock(status=302)
        response.read.return_value = b"x" * (smoke.MAX_RESPONSE_BYTES + 1)
        connection = unittest.mock.Mock()
        connection.getresponse.return_value = response
        with patch.object(smoke.http.client, "HTTPSConnection", return_value=connection) as factory:
            with self.assertRaisesRegex(ValueError, "safety limit"):
                smoke.fetch(smoke.API_HOST, "/api/v1/health")
        factory.assert_called_once_with(smoke.API_HOST, timeout=15)
        response.read.assert_called_once_with(smoke.MAX_RESPONSE_BYTES + 1)
        connection.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
