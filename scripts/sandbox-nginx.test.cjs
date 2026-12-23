const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const config = fs.readFileSync(
  path.join(__dirname, '../infra/docker/sandbox/nginx.conf'),
  'utf8',
);
const bootstrap = fs.readFileSync(
  path.join(__dirname, '../infra/docker/sandbox/nginx-acme.conf'),
  'utf8',
);

test('sandbox origin restricts public routes and does not expose Grafana', () => {
  assert.match(config, /server_name api\.sandbox\.khatavani\.in;/);
  assert.match(config, /location \/api\/\s*\{[^}]*proxy_pass http:\/\/sandbox_api;/s);
  assert.match(config, /location \/auth\/\s*\{[^}]*proxy_pass http:\/\/sandbox_keycloak;/s);
  assert.match(config, /location = \/auth\/admin\s*\{\s*return 404;/);
  assert.match(config, /location \^~ \/auth\/admin\/\s*\{\s*return 404;/);
  assert.doesNotMatch(config, /grafana|powersync/i);
  assert.match(config, /location \/\s*\{\s*return 404;/);
});

test('sandbox origin requires TLS and does not trust incoming forwarded headers', () => {
  assert.match(config, /ssl_certificate \/run\/khatavani-tls\/live\/origin\.sandbox\.khatavani\.in\/fullchain\.pem;/);
  assert.match(config, /ssl_certificate_key \/run\/khatavani-tls\/live\/origin\.sandbox\.khatavani\.in\/privkey\.pem;/);
  assert.match(config, /ssl_protocols TLSv1\.2 TLSv1\.3;/);
  assert.equal((config.match(/proxy_set_header X-Forwarded-For \$remote_addr;/g) || []).length, 2);
  assert.doesNotMatch(config, /\$proxy_add_x_forwarded_for|\$http_x_forwarded_for/);
  assert.match(config, /location \^~ \/\.well-known\/acme-challenge\//);
});

test('bootstrap serves only origin ACME challenges without a certificate or upstream', () => {
  assert.match(bootstrap, /server_name origin\.sandbox\.khatavani\.in;/);
  assert.match(bootstrap, /location \^~ \/\.well-known\/acme-challenge\/\s*\{[^}]*root \/var\/www\/certbot;[^}]*try_files \$uri =404;/s);
  assert.match(bootstrap, /server_name _;\s*return 404;/);
  assert.match(bootstrap, /location \/\s*\{\s*return 404;/);
  assert.doesNotMatch(bootstrap, /listen 443|ssl_certificate|proxy_pass/);
});
