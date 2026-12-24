import io
import http.server
import json
import os
from pathlib import Path
import shutil
import socket
import ssl
import subprocess
import tempfile
import threading
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch

import sandbox_smoke as smoke


def responses():
    return {
        (smoke.API_HOST, "/api/v1/health"): (200, b'{"status":"ok"}'),
        (smoke.ORIGIN_HOST, "/api/v1/health"): (200, b'{"status":"ok"}'),
        (smoke.API_HOST, "/auth/realms/khatavani/.well-known/openid-configuration"): (
            200, json.dumps({"issuer": smoke.ISSUER}).encode(),
        ),
        (smoke.API_HOST, "/api/docs-json"): (200, b'{"info":{"title":"Khatavani API"}}'),
        (smoke.API_HOST, "/api/v1/auth/me"): (401, b""),
        (smoke.API_HOST, "/auth/admin"): (404, b""),
        (smoke.API_HOST, "/auth/admin/realms"): (404, b""),
        (smoke.API_HOST, "/grafana/"): (404, b""),
        (smoke.ORIGIN_HOST, "/api/v1/auth/me"): (401, b""),
        (smoke.ORIGIN_HOST, "/auth/admin"): (404, b""),
        (smoke.ORIGIN_HOST, "/auth/admin/realms"): (404, b""),
        (smoke.ORIGIN_HOST, "/grafana/"): (404, b""),
        (smoke.DOCS_HOST, "/dev/docs/"): (200, b"<html>Khatavani</html>"),
    }


class SandboxSmokeTest(unittest.TestCase):
    def test_checks_expected_https_routes_and_access_boundaries(self):
        expected = responses()
        calls = []

        def fetch(host, path, *, host_header=None):
            calls.append((host, path, host_header))
            return expected[(host, path)]

        smoke.smoke(fetch)
        self.assertEqual(calls, [
            (host, path, smoke.API_HOST if host == smoke.ORIGIN_HOST else None)
            for host, path in expected
        ])

    def test_rejects_unhealthy_wrong_issuer_redirects_and_exposed_routes(self):
        health = (smoke.API_HOST, "/api/v1/health")
        issuer = (smoke.API_HOST, "/auth/realms/khatavani/.well-known/openid-configuration")
        cases = [
            (health, (200, b'{"status":"error"}')),
            (health, (200, b"invalid")),
            ((smoke.ORIGIN_HOST, "/api/v1/health"), (200, b'{"status":"error"}')),
            ((smoke.ORIGIN_HOST, "/api/v1/health"), (302, b"")),
            (issuer, (200, b'{"issuer":"https://other.example"}')),
            ((smoke.API_HOST, "/api/docs-json"), (200, b'{"info":{"title":"other"}}')),
            ((smoke.API_HOST, "/api/v1/auth/me"), (200, b"private")),
            ((smoke.API_HOST, "/auth/admin"), (302, b"")),
            ((smoke.API_HOST, "/auth/admin/realms"), (200, b"")),
            ((smoke.API_HOST, "/grafana/"), (200, b"")),
            ((smoke.ORIGIN_HOST, "/api/v1/auth/me"), (200, b"private")),
            ((smoke.ORIGIN_HOST, "/auth/admin"), (302, b"")),
            ((smoke.ORIGIN_HOST, "/auth/admin/realms"), (200, b"")),
            ((smoke.ORIGIN_HOST, "/grafana/"), (200, b"")),
            ((smoke.DOCS_HOST, "/dev/docs/"), (200, b"other site")),
        ]
        for key, value in cases:
            example = responses()
            example[key] = value
            with self.subTest(endpoint=key), self.assertRaises(ValueError):
                smoke.smoke(lambda host, path, **kwargs: example[(host, path)])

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

    def test_origin_fetch_uses_origin_tls_hostname_and_forwarded_api_host(self):
        response = unittest.mock.Mock(status=200)
        response.read.return_value = b'{"status":"ok"}'
        connection = unittest.mock.Mock()
        connection.getresponse.return_value = response
        with patch.object(smoke.http.client, "HTTPSConnection", return_value=connection) as factory:
            self.assertEqual(
                smoke.fetch(smoke.ORIGIN_HOST, "/api/v1/health", host_header=smoke.API_HOST),
                (200, b'{"status":"ok"}'),
            )
        factory.assert_called_once_with(smoke.ORIGIN_HOST, timeout=15)
        connection.request.assert_called_once_with(
            "GET", "/api/v1/health",
            headers={"Accept": "*/*", "Host": smoke.API_HOST},
        )
        connection.close.assert_called_once()

    def test_rejects_tls_trust_overrides_before_connecting(self):
        for name in ("SSL_CERT_FILE", "SSL_CERT_DIR", "OPENSSL_CONF", "OPENSSL_MODULES"):
            with self.subTest(name=name), patch.dict(os.environ, {name: "untrusted"}), \
                    patch.object(smoke.http.client, "HTTPSConnection") as factory:
                with self.assertRaisesRegex(ValueError, "trust overrides"):
                    smoke.fetch(smoke.ORIGIN_HOST, "/api/v1/health", host_header=smoke.API_HOST)
                factory.assert_not_called()

    @unittest.skipUnless(shutil.which("openssl"), "OpenSSL is unavailable")
    def test_direct_origin_uses_sni_and_rejects_untrusted_certificate(self):
        requests = []
        server_names = []

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                requests.append((self.path, self.headers.get("Host")))
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b'{"status":"ok"}')

            def log_message(self, format, *args):
                pass

        with tempfile.TemporaryDirectory() as directory:
            cert = Path(directory) / "cert.pem"
            key = Path(directory) / "key.pem"
            subprocess.run(
                [
                    "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                    "-subj", f"/CN={smoke.ORIGIN_HOST}",
                    "-addext", f"subjectAltName=DNS:{smoke.ORIGIN_HOST}",
                    "-keyout", str(key), "-out", str(cert),
                ],
                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                check=True, timeout=30,
            )
            server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
            server_context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            server_context.load_cert_chain(cert, key)
            server_context.set_servername_callback(
                lambda connection, name, context: server_names.append(name),
            )
            server.socket = server_context.wrap_socket(server.socket, server_side=True)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            real_connect = socket.create_connection

            def local_connect(address, *args, **kwargs):
                if address[0] not in (smoke.ORIGIN_HOST, "wrong.example"):
                    raise ValueError("Unexpected test hostname.")
                return real_connect(("127.0.0.1", server.server_port), *args, **kwargs)

            try:
                trusted = ssl.create_default_context(cafile=str(cert))
                with patch.object(socket, "create_connection", side_effect=local_connect), \
                        patch.object(ssl, "_create_default_https_context", return_value=trusted):
                    self.assertEqual(
                        smoke.fetch(smoke.ORIGIN_HOST, "/api/v1/health", host_header=smoke.API_HOST),
                        (200, b'{"status":"ok"}'),
                    )
                self.assertEqual(server_names, [smoke.ORIGIN_HOST])
                self.assertEqual(requests, [("/api/v1/health", smoke.API_HOST)])

                with patch.object(socket, "create_connection", side_effect=local_connect), \
                        patch.object(ssl, "_create_default_https_context", return_value=trusted):
                    with self.assertRaises(ssl.SSLCertVerificationError):
                        smoke.fetch("wrong.example", "/api/v1/health", host_header=smoke.API_HOST)

                untrusted = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
                with patch.object(socket, "create_connection", side_effect=local_connect), \
                        patch.object(ssl, "_create_default_https_context", return_value=untrusted):
                    with self.assertRaises(ssl.SSLCertVerificationError):
                        smoke.fetch(smoke.ORIGIN_HOST, "/api/v1/health", host_header=smoke.API_HOST)
            finally:
                server.shutdown()
                server.server_close()
                thread.join(timeout=5)


if __name__ == "__main__":
    unittest.main()
