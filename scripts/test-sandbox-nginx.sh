#!/usr/bin/env bash
set -euo pipefail

work="$(mktemp -d)"
network=''
mock=''
proxy=''
cleanup() {
  status=$?
  trap - EXIT
  for id in "${proxy}" "${mock}"; do
    if [[ -n "${id}" ]] && ! docker rm --force "${id}" >/dev/null; then
      echo 'Failed to remove a sandbox proxy test container.' >&2
      status=1
    fi
  done
  if [[ -n "${network}" ]] && ! docker network rm "${network}" >/dev/null; then
    echo 'Failed to remove the sandbox proxy test network.' >&2
    status=1
  fi
  rm -f -- "${work}/fullchain.pem" "${work}/privkey.pem"
  rmdir -- "${work}"
  exit "${status}"
}
trap cleanup EXIT

openssl req -x509 -newkey rsa:2048 -nodes -days 1 \
  -subj '/CN=origin.sandbox.khatavani.in' \
  -keyout "${work}/privkey.pem" -out "${work}/fullchain.pem" >/dev/null 2>&1
network="$(docker network create "khatavani-proxy-test-${RANDOM}-${RANDOM}")"
mock="$(docker run --detach --network "${network}" --network-alias api \
  --network-alias keycloak node:22-alpine node -e \
  'const http=require("node:http"); for(const p of [3000,8080]) http.createServer((req,res)=>{res.end(JSON.stringify({port:p,path:req.url,host:req.headers.host,authorization:req.headers.authorization,forwarded:req.headers["x-forwarded-for"]}));}).listen(p,"0.0.0.0");')"
proxy="$(docker run --detach --network "${network}" --publish '127.0.0.1::443' \
  --mount "type=bind,src=$(pwd)/infra/docker/sandbox/nginx.conf,dst=/etc/nginx/conf.d/default.conf,readonly" \
  --mount "type=bind,src=${work},dst=/run/khatavani-tls,readonly" \
  nginx:1.27-alpine)"
docker exec "${proxy}" nginx -t
port="$(docker port "${proxy}" 443/tcp)"
port="${port##*:}"
url="https://127.0.0.1:${port}"

body=''
for attempt in {1..30}; do
  if body="$(curl --silent --show-error --insecure --fail \
      -H 'Host: api.sandbox.khatavani.in' \
      -H 'Authorization: Bearer synthetic-token' \
      -H 'X-Forwarded-For: 192.0.2.123' "${url}/api/probe" 2>/dev/null)"; then
    break
  fi
  sleep 1
done
if [[ -z "${body}" ]]; then
  echo 'Sandbox API proxy did not become ready.' >&2
  exit 1
fi
printf '%s' "${body}" | node -e '
  const fs = require("node:fs");
  const assert = require("node:assert/strict");
  const data = JSON.parse(fs.readFileSync(0, "utf8"));
  assert.equal(data.port, 3000);
  assert.equal(data.path, "/api/probe");
  assert.equal(data.host, "api.sandbox.khatavani.in");
  assert.equal(data.authorization, "Bearer synthetic-token");
  assert.notEqual(data.forwarded, "192.0.2.123");
'
body="$(curl --silent --show-error --insecure --fail \
  -H 'Host: api.sandbox.khatavani.in' "${url}/auth/realms/khatavani")"
printf '%s' "${body}" | node -e '
  const fs = require("node:fs");
  const assert = require("node:assert/strict");
  const data = JSON.parse(fs.readFileSync(0, "utf8"));
  assert.equal(data.port, 8080);
  assert.equal(data.path, "/auth/realms/khatavani");
'
for path in / /grafana/ /sync/ /auth/admin /auth/admin/realms; do
  code="$(curl --silent --show-error --insecure --output /dev/null --write-out '%{http_code}' \
    -H 'Host: api.sandbox.khatavani.in' "${url}${path}")"
  if [[ "${code}" != 404 ]]; then
    echo "Unexpected status ${code} for ${path}." >&2
    exit 1
  fi
done
code="$(curl --silent --show-error --insecure --output /dev/null --write-out '%{http_code}' \
  -H 'Host: invalid.example' "${url}/api/probe")"
if [[ "${code}" != 404 ]]; then
  echo "Unexpected status ${code} for an unknown host." >&2
  exit 1
fi
echo 'Sandbox proxy routing and isolation checks passed.'
