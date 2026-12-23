const assert = require('node:assert/strict');

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { input += chunk; });
process.stdin.on('end', () => {
  const config = JSON.parse(input);
  assert.equal(config.name, 'khatavani-sandbox');
  const services = config.services;
  assert.deepEqual(Object.keys(services).sort(), ['api', 'grafana', 'keycloak', 'nginx']);
  assert.match(services.api.image, /@sha256:[a-f0-9]{64}$/);
  for (const name of ['api', 'keycloak', 'grafana']) {
    assert.equal(services[name].ports, undefined, `${name} must not publish host ports`);
  }
  assert.deepEqual(
    services.nginx.ports.map(({ published }) => String(published)).sort(),
    ['443', '80'],
  );
  const certificateMounts = services.nginx.volumes.filter(({ target }) =>
    target.startsWith('/run/khatavani-tls/'),
  );
  assert.deepEqual(
    certificateMounts.map(({ target }) => target).sort(),
    [
      '/run/khatavani-tls/archive/origin.sandbox.khatavani.in',
      '/run/khatavani-tls/live/origin.sandbox.khatavani.in',
    ],
  );
  for (const mount of certificateMounts) {
    assert.equal(mount.type, 'bind');
    assert.equal(mount.read_only, true);
    assert.ok(mount.source.endsWith(mount.target.replace('/run/khatavani-tls', '')));
  }
  assert.deepEqual(Object.keys(services.grafana.networks), ['monitoring']);
  assert.equal(config.networks.monitoring.internal, true);
  assert.equal(services.api.environment.KEYCLOAK_ADMIN_PASSWORD, undefined);
  assert.equal(services.api.environment.GF_SECURITY_ADMIN_PASSWORD, undefined);
  assert.equal(services.keycloak.environment.DATABASE_URL, undefined);
  assert.equal(services.keycloak.environment.KC_DB_PASSWORD, 'quote"and\\backslash\'and$$dollar');
  assert.equal(services.nginx.environment, undefined);
  console.log('Sandbox Compose isolation and configuration checks passed.');
});
