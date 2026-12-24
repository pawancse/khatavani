#!/usr/bin/env python3
"""Print one required string field from a private sandbox discovery JSON file.

Used by the deployment job to read discovery output without echoing the
whole file or any other field to the workflow log.
"""
import json
import sys


def read_field(path, field):
    with open(path, "r", encoding="utf-8") as handle:
        data = json.load(handle)
    if not isinstance(data, dict):
        raise ValueError("Sandbox discovery output is invalid.")
    value = data.get(field)
    if not isinstance(value, str) or not value:
        raise ValueError(f"Sandbox discovery output is missing '{field}'.")
    return value


def main():
    if len(sys.argv) != 3:
        print("Usage: sandbox_json_field.py <path> <field>", file=sys.stderr)
        return 1
    try:
        print(read_field(sys.argv[1], sys.argv[2]))
    except (OSError, ValueError, UnicodeDecodeError, json.JSONDecodeError):
        print("Sandbox discovery output could not be read.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
