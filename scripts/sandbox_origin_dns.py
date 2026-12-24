#!/usr/bin/env python3
import ipaddress
import json
import socket
import sys

from sandbox_certificate import ORIGIN_HOST


MAX_INPUT_BYTES = 4096


def verify_origin_dns(expected_public_ip, resolver=socket.getaddrinfo):
    if not isinstance(expected_public_ip, str):
        raise ValueError("The verified sandbox public IPv4 address is invalid.")
    try:
        expected = ipaddress.IPv4Address(expected_public_ip)
    except (ValueError, TypeError) as error:
        raise ValueError("The verified sandbox public IPv4 address is invalid.") from error
    if not expected.is_global or expected.is_multicast:
        raise ValueError("The verified sandbox public IPv4 address is invalid.")

    try:
        results = resolver(ORIGIN_HOST, 80, socket.AF_UNSPEC, socket.SOCK_STREAM, socket.IPPROTO_TCP)
    except OSError as error:
        raise ValueError("Sandbox origin DNS resolution failed.") from error
    if not results:
        raise ValueError("Sandbox origin DNS returned no addresses.")
    for result in results:
        try:
            family, _, _, _, address = result
            if family != socket.AF_INET or ipaddress.IPv4Address(address[0]) != expected:
                raise ValueError("Sandbox origin DNS does not match the verified instance.")
        except (IndexError, TypeError, ValueError) as error:
            raise ValueError("Sandbox origin DNS does not match the verified instance.") from error


def unique_pairs(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Sandbox origin DNS input contains duplicate fields.")
        result[key] = value
    return result


def main():
    try:
        raw = sys.stdin.buffer.read(MAX_INPUT_BYTES + 1)
        if len(raw) > MAX_INPUT_BYTES:
            raise ValueError("Sandbox origin DNS input is oversized.")
        payload = json.loads(raw, object_pairs_hook=unique_pairs)
        if not isinstance(payload, dict) or set(payload) != {"publicIp"}:
            raise ValueError("Sandbox origin DNS input is invalid.")
        verify_origin_dns(payload["publicIp"])
    except (OSError, UnicodeDecodeError, ValueError):
        print("Sandbox origin DNS validation failed; inspect DNS and target privately.", file=sys.stderr)
        return 1
    print("Sandbox origin DNS matches the supplied address in the host resolver.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
