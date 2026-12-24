#!/usr/bin/env bash
set -euo pipefail

work="$(mktemp -d)"
network=''
mock=''
proxy=''
bootstrap=''
cleanup() {
  status=$?
  trap - EXIT
  for id in "${bootstrap}" "${proxy}" "${mock}"; do
    if [[ -n "${id}" ]] && ! docker rm --force "${id}" >/dev/null; then
      echo 'Failed to remove a sandbox proxy test container.' >&2
      status=1
    fi
  done
  if [[ -n "${network}" ]] && ! docker network rm "${network}" >/dev/null; then
    echo 'Failed to remove the sandbox proxy test network.' >&2
    status=1
  fi
  rm -f -- "${work}/tls/live/origin.sandbox.khatavani.in/fullchain.pem" \
    "${work}/tls/live/origin.sandbox.khatavani.in/privkey.pem" \
    "${work}/tls/archive/origin.sandbox.khatavani.in/fullchain1.pem" \
    "${work}/tls/archive/origin.sandbox.khatavani.in/privkey1.pem" \
    "${work}/tls/archive/origin.sandbox.khatavani.in/fullchain2.pem" \
    "${work}/tls/archive/origin.sandbox.khatavani.in/privkey2.pem" \
    "${work}/acme/.well-known/acme-challenge/probe"
  for directory in "${work}/tls/live/origin.sandbox.khatavani.in" "${work}/tls/live" \
    "${work}/tls/archive/origin.sandbox.khatavani.in" "${work}/tls/archive" "${work}/tls" \
    "${work}/acme/.well-known/acme-challenge" "${work}/acme/.well-known" "${work}/acme"; do
    if [[ -d "${directory}" ]] && ! rmdir -- "${directory}"; then status=1; fi
  done
  rmdir -- "${work}"
  exit "${status}"
}
trap cleanup EXIT

mkdir -p "${work}/acme/.well-known/acme-challenge"
chmod 755 "${work}/acme" "${work}/acme/.well-known" "${work}/acme/.well-known/acme-challenge"
printf 'synthetic-challenge' > "${work}/acme/.well-known/acme-challenge/probe"
chmod 644 "${work}/acme/.well-known/acme-challenge/probe"
bootstrap="$(docker run --detach --publish '127.0.0.1::80' \
  --mount "type=bind,src=$(pwd)/infra/docker/sandbox/nginx-acme.conf,dst=/etc/nginx/conf.d/default.conf,readonly" \
  --mount "type=bind,src=${work}/acme,dst=/var/www/certbot,readonly" \
  nginx:1.27-alpine)"
docker exec "${bootstrap}" nginx -t
bootstrap_port="$(docker port "${bootstrap}" 80/tcp)"
bootstrap_port="${bootstrap_port##*:}"
bootstrap_url="http://127.0.0.1:${bootstrap_port}"
challenge=''
for attempt in {1..30}; do
  if challenge="$(curl --silent --show-error --fail \
      -H 'Host: origin.sandbox.khatavani.in' \
      "${bootstrap_url}/.well-known/acme-challenge/probe" 2>/dev/null)"; then
    break
  fi
  sleep 1
done
if [[ "${challenge}" != 'synthetic-challenge' ]]; then
  echo 'Sandbox ACME bootstrap did not serve its challenge.' >&2
  exit 1
fi
for target in "/api/probe" "/"; do
  code="$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' \
    -H 'Host: origin.sandbox.khatavani.in' "${bootstrap_url}${target}")"
  if [[ "${code}" != 404 ]]; then
    echo "Unexpected bootstrap status ${code} for ${target}." >&2
    exit 1
  fi
done
code="$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' \
  -H 'Host: invalid.example' "${bootstrap_url}/.well-known/acme-challenge/probe")"
if [[ "${code}" != 404 ]]; then
  echo "Unexpected bootstrap status ${code} for an unknown host." >&2
  exit 1
fi

mkdir -p "${work}/tls/live/origin.sandbox.khatavani.in" "${work}/tls/archive/origin.sandbox.khatavani.in"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 \
  -subj '/CN=origin.sandbox.khatavani.in' \
  -keyout "${work}/tls/archive/origin.sandbox.khatavani.in/privkey1.pem" \
  -out "${work}/tls/archive/origin.sandbox.khatavani.in/fullchain1.pem" >/dev/null 2>&1
ln -s ../../archive/origin.sandbox.khatavani.in/fullchain1.pem \
  "${work}/tls/live/origin.sandbox.khatavani.in/fullchain.pem"
ln -s ../../archive/origin.sandbox.khatavani.in/privkey1.pem \
  "${work}/tls/live/origin.sandbox.khatavani.in/privkey.pem"
network="$(docker network create "khatavani-proxy-test-${RANDOM}-${RANDOM}")"
mock="$(docker run --detach --network "${network}" --network-alias api \
  --network-alias keycloak node:22-alpine node -e \
  'const http=require("node:http"); for(const p of [3000,8080]) http.createServer((req,res)=>{res.end(JSON.stringify({port:p,path:req.url,host:req.headers.host,authorization:req.headers.authorization,forwarded:req.headers["x-forwarded-for"]}));}).listen(p,"0.0.0.0");')"
proxy="$(docker run --detach --network "${network}" --publish '127.0.0.1::443' \
  --mount "type=bind,src=$(pwd)/infra/docker/sandbox/nginx.conf,dst=/etc/nginx/conf.d/default.conf,readonly" \
  --mount "type=bind,src=${work}/tls/live/origin.sandbox.khatavani.in,dst=/run/khatavani-tls/live/origin.sandbox.khatavani.in,readonly" \
  --mount "type=bind,src=${work}/tls/archive/origin.sandbox.khatavani.in,dst=/run/khatavani-tls/archive/origin.sandbox.khatavani.in,readonly" \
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
openssl req -x509 -newkey rsa:2048 -nodes -days 1 \
  -subj '/CN=origin.sandbox.khatavani.in' \
  -keyout "${work}/tls/archive/origin.sandbox.khatavani.in/privkey2.pem" \
  -out "${work}/tls/archive/origin.sandbox.khatavani.in/fullchain2.pem" >/dev/null 2>&1
expected="$(openssl x509 -in "${work}/tls/archive/origin.sandbox.khatavani.in/fullchain2.pem" -noout -fingerprint -sha256)"
ln -sfn ../../archive/origin.sandbox.khatavani.in/fullchain2.pem \
  "${work}/tls/live/origin.sandbox.khatavani.in/fullchain.pem"
ln -sfn ../../archive/origin.sandbox.khatavani.in/privkey2.pem \
  "${work}/tls/live/origin.sandbox.khatavani.in/privkey.pem"
docker exec "${proxy}" nginx -t
docker exec "${proxy}" nginx -s reload
actual=''
for attempt in {1..30}; do
  if actual="$(openssl s_client -connect "127.0.0.1:${port}" \
      -servername origin.sandbox.khatavani.in </dev/null 2>/dev/null \
      | openssl x509 -noout -fingerprint -sha256 2>/dev/null)" \
      && [[ "${actual}" == "${expected}" ]]; then
    break
  fi
  sleep 1
done
if [[ "${actual}" != "${expected}" ]]; then
  echo 'Sandbox proxy did not serve the renewed certificate.' >&2
  exit 1
fi
echo 'Sandbox proxy routing, isolation, and certificate reload checks passed.'
