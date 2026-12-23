import io
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch

import sandbox_certificate as certificate


class SandboxCertificateTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.directory = Path(self.temporary.name)
        (self.directory / "fullchain.pem").write_text("synthetic certificate")
        (self.directory / "privkey.pem").write_text("synthetic key")

    def test_requires_trusted_hostname_and_matching_key_without_custom_ca_overrides(self):
        responses = [
            subprocess.CompletedProcess([], 0, b"", b""),
            subprocess.CompletedProcess([], 0, b"", b""),
            subprocess.CompletedProcess([], 0, b"public-key\n", b""),
            subprocess.CompletedProcess([], 0, b"public-key\n", b""),
        ]
        with patch.dict(os.environ, {"SSL_CERT_FILE": "untrusted", "OPENSSL_CONF": "untrusted"}), \
                patch.object(certificate.subprocess, "run", side_effect=responses) as run:
            certificate.verify_certificate(self.directory)
        self.assertEqual(run.call_count, 4)
        self.assertIn("-checkend", run.call_args_list[0].args[0])
        verify = run.call_args_list[1].args[0]
        self.assertEqual(verify[1:6], [
            "verify", "-purpose", "sslserver", "-verify_hostname", certificate.ORIGIN_HOST,
        ])
        for call in run.call_args_list:
            self.assertNotIn("SSL_CERT_FILE", call.kwargs["env"])
            self.assertNotIn("OPENSSL_CONF", call.kwargs["env"])
            self.assertEqual(call.kwargs["stdin"], subprocess.DEVNULL)

    def test_rejects_missing_files_expiring_or_untrusted_certificates_and_mismatched_key(self):
        (self.directory / "privkey.pem").unlink()
        with patch.object(certificate.subprocess, "run") as run:
            with self.assertRaisesRegex(ValueError, "missing or invalid"):
                certificate.verify_certificate(self.directory)
            run.assert_not_called()
        (self.directory / "privkey.pem").write_text("synthetic key")
        good = subprocess.CompletedProcess([], 0, b"public-key", b"")
        bad = subprocess.CompletedProcess([], 1, b"", b"private details")
        for sequence in ([bad], [good, bad], [good, good, good, subprocess.CompletedProcess([], 0, b"other", b"")]):
            with self.subTest(sequence=sequence), \
                    patch.object(certificate.subprocess, "run", side_effect=sequence):
                with self.assertRaises(ValueError) as error:
                    certificate.verify_certificate(self.directory)
                self.assertNotIn("private details", str(error.exception))

    def test_timeout_and_cli_failure_do_not_print_private_details(self):
        with patch.object(certificate.subprocess, "run", side_effect=subprocess.TimeoutExpired("openssl", 30)):
            with self.assertRaisesRegex(ValueError, "timed out"):
                certificate.verify_certificate(self.directory)
        stdout, stderr = io.StringIO(), io.StringIO()
        with patch.object(certificate.sys, "argv", ["certificate", "--tls-dir", str(self.directory)]), \
                patch.object(certificate, "verify_certificate", side_effect=ValueError("private details")), \
                redirect_stdout(stdout), redirect_stderr(stderr):
            self.assertEqual(certificate.main(), 1)
        self.assertNotIn("private details", stdout.getvalue() + stderr.getvalue())

    @unittest.skipUnless(shutil.which("openssl"), "OpenSSL is unavailable")
    def test_rejects_an_actual_untrusted_self_signed_certificate(self):
        subprocess.run(
            [
                "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "9",
                "-subj", f"/CN={certificate.ORIGIN_HOST}",
                "-addext", f"subjectAltName=DNS:{certificate.ORIGIN_HOST}",
                "-keyout", str(self.directory / "privkey.pem"),
                "-out", str(self.directory / "fullchain.pem"),
            ],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=True,
            timeout=30,
        )
        with self.assertRaisesRegex(ValueError, "validation failed"):
            certificate.verify_certificate(self.directory)

    @unittest.skipUnless(shutil.which("openssl"), "OpenSSL is unavailable")
    def test_validates_a_real_chain_hostname_expiration_and_key_match(self):
        root_key = self.directory / "root.key"
        root_cert = self.directory / "root.pem"
        request = self.directory / "request.pem"
        leaf = self.directory / "leaf.pem"
        key = self.directory / "privkey.pem"
        fullchain = self.directory / "fullchain.pem"

        def run(*args):
            subprocess.run(
                ["openssl", *map(str, args)], stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True, timeout=30,
            )

        run(
            "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "9",
            "-subj", "/CN=Synthetic test root",
            "-addext", "basicConstraints=critical,CA:TRUE",
            "-addext", "keyUsage=critical,keyCertSign,cRLSign",
            "-keyout", root_key, "-out", root_cert,
        )
        run(
            "req", "-new", "-newkey", "rsa:2048", "-nodes",
            "-subj", f"/CN={certificate.ORIGIN_HOST}",
            "-addext", f"subjectAltName=DNS:{certificate.ORIGIN_HOST}",
            "-addext", "extendedKeyUsage=serverAuth",
            "-keyout", key, "-out", request,
        )
        run(
            "x509", "-req", "-in", request, "-CA", root_cert, "-CAkey", root_key,
            "-CAcreateserial", "-days", "9", "-copy_extensions", "copy", "-out", leaf,
        )
        fullchain.write_bytes(leaf.read_bytes() + root_cert.read_bytes())
        real_run = subprocess.run

        def trust_test_root(*args, **kwargs):
            kwargs["env"] = {**kwargs["env"], "SSL_CERT_FILE": str(root_cert)}
            return real_run(*args, **kwargs)

        with patch.object(certificate.subprocess, "run", side_effect=trust_test_root):
            certificate.verify_certificate(self.directory)
            with patch.object(certificate, "ORIGIN_HOST", "wrong.example"):
                with self.assertRaises(ValueError):
                    certificate.verify_certificate(self.directory)
            with patch.object(certificate, "MIN_VALIDITY_SECONDS", 10 * 24 * 60 * 60):
                with self.assertRaises(ValueError):
                    certificate.verify_certificate(self.directory)
            key.write_bytes(root_key.read_bytes())
            with self.assertRaisesRegex(ValueError, "do not match"):
                certificate.verify_certificate(self.directory)


if __name__ == "__main__":
    unittest.main()
