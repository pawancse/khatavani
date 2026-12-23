import copy
import io
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch

import sandbox_cert_renewal as renewal


CONTAINER = "a" * 64
SINGLE_NAME = f"X509v3 Subject Alternative Name:\n    DNS:{renewal.certificate.ORIGIN_HOST}\n".encode()


def container():
    return {
        "Id": CONTAINER,
        "Config": {"Labels": {
            "com.docker.compose.project": renewal.PROJECT,
            "com.docker.compose.service": "nginx",
        }},
        "State": {"Running": True},
        "Mounts": [
            {
                "Type": "bind", "Source": f"{renewal.TLS_ROOT}/live/{renewal.certificate.ORIGIN_HOST}",
                "Destination": f"/run/khatavani-tls/live/{renewal.certificate.ORIGIN_HOST}", "RW": False,
            },
            {
                "Type": "bind", "Source": f"{renewal.TLS_ROOT}/archive/{renewal.certificate.ORIGIN_HOST}",
                "Destination": f"/run/khatavani-tls/archive/{renewal.certificate.ORIGIN_HOST}", "RW": False,
            },
            {"Type": "bind", "Source": renewal.ACME_ROOT, "Destination": "/var/www/certbot", "RW": False},
        ],
    }


def result(output=b"", status=0):
    return subprocess.CompletedProcess([], status, output, b"private details")


class SandboxCertRenewalTest(unittest.TestCase):
    def test_renews_verified_origin_then_validates_and_reloads_exact_container(self):
        responses = [
            result((CONTAINER + "\n").encode()),
            result(json.dumps([container()]).encode()),
            result(SINGLE_NAME),
            result(),
            result(),
            result(),
        ]
        with patch.object(renewal.subprocess, "run", side_effect=responses) as run, \
                patch.object(renewal.certificate, "verify_certificate") as verify, \
                patch.object(renewal, "verify_served_certificate") as served:
            renewal.renew()
        self.assertEqual(run.call_count, 6)
        calls = [call.args[0] for call in run.call_args_list]
        self.assertIn(f"label=com.docker.compose.project={renewal.PROJECT}", calls[0])
        self.assertEqual(calls[1][-1], CONTAINER)
        self.assertEqual(calls[2], [
            "/usr/bin/openssl", "x509", "-in", str(renewal.LIVE_DIR / "fullchain.pem"),
            "-noout", "-ext", "subjectAltName",
        ])
        self.assertEqual(calls[3], [
            "/usr/bin/certbot", "renew", "--cert-name", renewal.certificate.ORIGIN_HOST,
            "--webroot", "--webroot-path", renewal.ACME_ROOT, "--non-interactive",
            "--no-directory-hooks", "--quiet",
        ])
        self.assertEqual(calls[4], [*renewal.DOCKER, "exec", CONTAINER, "nginx", "-t"])
        self.assertEqual(calls[5], [*renewal.DOCKER, "exec", CONTAINER, "nginx", "-s", "reload"])
        verify.assert_called_once_with(renewal.LIVE_DIR)
        served.assert_called_once_with()
        for call in run.call_args_list:
            self.assertEqual(call.kwargs["stdin"], subprocess.DEVNULL)
            self.assertEqual(call.kwargs["env"], renewal.COMMAND_ENV)

    def test_rejects_missing_ambiguous_or_malformed_container_before_certbot(self):
        for listing in (b"", (CONTAINER + "\n" + CONTAINER + "\n").encode(), b"short-id\n", b"\xff"):
            with self.subTest(listing=listing), \
                    patch.object(renewal.subprocess, "run", return_value=result(listing)) as run:
                with self.assertRaises(ValueError):
                    renewal.renew()
                self.assertEqual(run.call_count, 1)

    def test_rejects_unexpected_container_identity_state_or_mounts_before_certbot(self):
        cases = []
        wrong_id = container()
        wrong_id["Id"] = "b" * 64
        cases.append(wrong_id)
        stopped = container()
        stopped["State"]["Running"] = False
        cases.append(stopped)
        wrong_project = container()
        wrong_project["Config"]["Labels"]["com.docker.compose.project"] = "other"
        cases.append(wrong_project)
        wrong_service = container()
        wrong_service["Config"]["Labels"]["com.docker.compose.service"] = "other"
        cases.append(wrong_service)
        for change in (
            {"Source": "/unexpected"}, {"RW": True}, {"Type": "volume"},
            {"Destination": "/unexpected"},
        ):
            item = container()
            item["Mounts"][0].update(change)
            cases.append(item)
        duplicate = container()
        duplicate["Mounts"].append(copy.deepcopy(duplicate["Mounts"][0]))
        cases.append(duplicate)
        wrong_acme = container()
        wrong_acme["Mounts"][2]["Source"] = "/unexpected"
        cases.append(wrong_acme)
        for case in cases:
            responses = [result((CONTAINER + "\n").encode()), result(json.dumps([case]).encode())]
            with self.subTest(case=case), \
                    patch.object(renewal.subprocess, "run", side_effect=responses) as run:
                with self.assertRaises(ValueError):
                    renewal.renew()
                self.assertEqual(run.call_count, 2)

    def test_rejects_invalid_inspection_response_before_certbot(self):
        for inspection in (b"not-json", b"{}", b"[]"):
            responses = [result((CONTAINER + "\n").encode()), result(inspection)]
            with self.subTest(inspection=inspection), \
                    patch.object(renewal.subprocess, "run", side_effect=responses) as run:
                with self.assertRaises(ValueError):
                    renewal.renew()
                self.assertEqual(run.call_count, 2)

    def test_stops_on_certbot_or_certificate_failure_before_reloading(self):
        first = [
            result((CONTAINER + "\n").encode()), result(json.dumps([container()]).encode()),
            result(SINGLE_NAME),
        ]
        with patch.object(renewal.subprocess, "run", side_effect=first + [result(status=1)]) as run, \
                patch.object(renewal.certificate, "verify_certificate") as verify:
            with self.assertRaisesRegex(ValueError, "renewal failed"):
                renewal.renew()
            self.assertEqual(run.call_count, 4)
            verify.assert_not_called()
        with patch.object(renewal.subprocess, "run", side_effect=first + [result()]) as run, \
                patch.object(renewal.certificate, "verify_certificate", side_effect=ValueError("private")):
            with self.assertRaises(ValueError):
                renewal.renew()
            self.assertEqual(run.call_count, 4)

    def test_stops_after_nginx_configuration_failure(self):
        responses = [
            result((CONTAINER + "\n").encode()), result(json.dumps([container()]).encode()),
            result(SINGLE_NAME), result(), result(status=1),
        ]
        with patch.object(renewal.subprocess, "run", side_effect=responses) as run, \
                patch.object(renewal.certificate, "verify_certificate"):
            with self.assertRaisesRegex(ValueError, "Nginx validation failed"):
                renewal.renew()
            self.assertEqual(run.call_count, 5)

    def test_reports_reload_failure(self):
        responses = [
            result((CONTAINER + "\n").encode()), result(json.dumps([container()]).encode()),
            result(SINGLE_NAME), result(), result(), result(status=1),
        ]
        with patch.object(renewal.subprocess, "run", side_effect=responses), \
                patch.object(renewal.certificate, "verify_certificate"):
            with self.assertRaisesRegex(ValueError, "Nginx reload failed") as error:
                renewal.renew()
        self.assertNotIn("private details", str(error.exception))

    def test_refuses_missing_or_additional_lineage_names_before_certbot(self):
        examples = (
            b"",
            b"X509v3 Subject Alternative Name:\n    DNS:other.example\n",
            SINGLE_NAME.rstrip() + b", DNS:other.example\n",
            b"X509v3 Subject Alternative Name:\n    IP Address:127.0.0.1\n",
        )
        for names in examples:
            responses = [
                result((CONTAINER + "\n").encode()),
                result(json.dumps([container()]).encode()),
                result(names),
            ]
            with self.subTest(names=names), \
                    patch.object(renewal.subprocess, "run", side_effect=responses) as run:
                with self.assertRaisesRegex(ValueError, "only the origin hostname"):
                    renewal.renew()
                self.assertEqual(run.call_count, 3)

    @unittest.skipUnless(shutil.which("openssl"), "OpenSSL is unavailable")
    def test_reads_real_certificate_subject_alternative_names(self):
        with tempfile.TemporaryDirectory() as directory:
            cert = Path(directory) / "fullchain.pem"
            key = Path(directory) / "key.pem"
            subprocess.run(
                [
                    "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                    "-subj", f"/CN={renewal.certificate.ORIGIN_HOST}",
                    "-addext", f"subjectAltName=DNS:{renewal.certificate.ORIGIN_HOST}",
                    "-keyout", str(key), "-out", str(cert),
                ],
                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                check=True, timeout=30,
            )
            output = subprocess.run(
                ["openssl", "x509", "-in", str(cert), "-noout", "-ext", "subjectAltName"],
                stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True, timeout=30,
            ).stdout
            with patch.object(renewal, "command", return_value=output):
                renewal.verify_lineage_names()
            pem = cert.read_bytes()
            with patch.object(renewal, "LIVE_DIR", Path(directory)), \
                    patch.object(renewal, "command", return_value=pem) as command:
                renewal.verify_served_certificate()
            self.assertEqual(command.call_args.kwargs["timeout"], 20)
            self.assertIn("-verify_hostname", command.call_args.args[0])

            second = Path(directory) / "other.pem"
            subprocess.run(
                [
                    "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                    "-subj", f"/CN={renewal.certificate.ORIGIN_HOST}",
                    "-keyout", str(Path(directory) / "other.key"), "-out", str(second),
                ],
                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                check=True, timeout=30,
            )
            with patch.object(renewal, "LIVE_DIR", Path(directory)), \
                    patch.object(renewal, "command", return_value=second.read_bytes()) as command, \
                    patch.object(renewal.time, "sleep"):
                with self.assertRaisesRegex(ValueError, "did not serve"):
                    renewal.verify_served_certificate()
                self.assertEqual(command.call_count, 10)

    def test_rejects_malformed_local_certificate(self):
        with patch.object(Path, "read_bytes", return_value=b"not a certificate"):
            with self.assertRaisesRegex(ValueError, "certificate data is invalid"):
                renewal.verify_served_certificate()

    def test_timeout_and_cli_errors_do_not_log_private_details(self):
        with patch.object(renewal.subprocess, "run", side_effect=subprocess.TimeoutExpired("private", 900)):
            with self.assertRaisesRegex(ValueError, "state requires private investigation"):
                renewal.renew()
        stdout, stderr = io.StringIO(), io.StringIO()
        with patch.object(renewal, "renew", side_effect=ValueError("private details")), \
                redirect_stdout(stdout), redirect_stderr(stderr):
            self.assertEqual(renewal.main(), 1)
        self.assertNotIn("private details", stdout.getvalue() + stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
