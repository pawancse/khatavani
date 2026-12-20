#!/usr/bin/env python3
import json
import re
import sys


parameters = json.load(sys.stdin)
if not isinstance(parameters, list) or not parameters:
    raise SystemExit("No runtime SSM parameters found for the requested stage")

seen = set()
for parameter in parameters:
    name = parameter.get("Name", "")
    key = name.rsplit("/", 1)[-1]
    value = parameter.get("Value")

    if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", key):
        raise SystemExit(f"Invalid runtime parameter name: {name}")
    if key in seen:
        raise SystemExit(f"Duplicate runtime environment variable: {key}")
    if not isinstance(value, str) or "\n" in value or "\r" in value:
        raise SystemExit(f"Runtime parameter must be a single-line string: {name}")

    seen.add(key)
    escaped = value.replace("\\", "\\\\").replace("'", "\\'")
    print(f"{key}='{escaped}'")
