import io
import json
import socket
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import Mock, patch

import sandbox_origin_dns as dns


def result(address, family=socket.AF_INET):
    return (family, socket.SOCK_STREAM, socket.IPPROTO_TCP, "", (address, 80))


class SandboxOriginDnsTest(unittest.TestCase):
    def test_requires_all_resolved_addresses_to_match_the_verified_instance(self):
        resolver = Mock(return_value=[result("8.8.8.8"), result("8.8.8.8")])
        dns.verify_origin_dns("8.8.8.8", resolver=resolver)
        resolver.assert_called_once_with(
            dns.ORIGIN_HOST, 80, socket.AF_UNSPEC, socket.SOCK_STREAM, socket.IPPROTO_TCP,
        )
        for records in (
            [],
            [result("1.1.1.1")],
            [result("8.8.8.8"), result("1.1.1.1")],
            [result("8.8.8.8"), result("2001:4860:4860::8888", socket.AF_INET6)],
            [("invalid",)],
        ):
            with self.subTest(records=records), self.assertRaises(ValueError):
                dns.verify_origin_dns("8.8.8.8", resolver=lambda *args: records)

    def test_rejects_nonpublic_or_invalid_expected_addresses_before_resolution(self):
        for expected in ("127.0.0.1", "10.0.0.1", "224.0.0.1", "::1", "invalid", None, 134744072):
            with self.subTest(expected=expected), patch.object(dns.socket, "getaddrinfo") as resolver:
                with self.assertRaises(ValueError):
                    dns.verify_origin_dns(expected, resolver=resolver)
                resolver.assert_not_called()

    def test_reports_dns_failures_without_details(self):
        with self.assertRaisesRegex(ValueError, "resolution failed"):
            dns.verify_origin_dns("8.8.8.8", resolver=lambda *args: (_ for _ in ()).throw(OSError("private")))

        stdin = io.TextIOWrapper(io.BytesIO(json.dumps({"publicIp": "8.8.8.8"}).encode()))
        stdout, stderr = io.StringIO(), io.StringIO()
        with patch.object(dns.sys, "stdin", stdin), \
                patch.object(dns, "verify_origin_dns", side_effect=ValueError("SECRET_FAILURE")), \
                redirect_stdout(stdout), redirect_stderr(stderr):
            self.assertEqual(dns.main(), 1)
        self.assertNotIn("SECRET_FAILURE", stdout.getvalue() + stderr.getvalue())
        self.assertNotIn("8.8.8.8", stdout.getvalue() + stderr.getvalue())

    def test_rejects_unexpected_or_oversized_input(self):
        for raw in (
            b'{"publicIp": "8.8.8.8", "extra": true}',
            b'{"publicIp": "8.8.8.8", "publicIp": "1.1.1.1"}',
            b"x" * (dns.MAX_INPUT_BYTES + 1),
        ):
            stdin = io.TextIOWrapper(io.BytesIO(raw))
            with patch.object(dns.sys, "stdin", stdin), patch.object(dns, "verify_origin_dns") as verify, \
                    redirect_stderr(io.StringIO()):
                self.assertEqual(dns.main(), 1)
                verify.assert_not_called()


if __name__ == "__main__":
    unittest.main()
