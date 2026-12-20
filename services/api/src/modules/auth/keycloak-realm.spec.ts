import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const realmExport: unknown = JSON.parse(
  readFileSync(resolve(__dirname, '../../../../../infra/keycloak/khatavani-realm.json'), 'utf8'),
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

describe('Keycloak realm export', () => {
  it('defines all required realm roles and grants the composite roles to super_admin', () => {
    if (
      !isRecord(realmExport) ||
      !isRecord(realmExport.roles) ||
      !isUnknownArray(realmExport.roles.realm)
    ) {
      throw new Error('Keycloak realm export has no realm roles');
    }

    const roles = realmExport.roles.realm.filter(isRecord);
    expect(roles.map((role) => role.name)).toEqual([
      'shopkeeper',
      'customer',
      'ca_auditor',
      'support',
      'marketing',
      'sales',
      'super_admin',
    ]);

    const superAdmin = roles.find((role) => role.name === 'super_admin');
    expect(superAdmin?.composites).toEqual({
      realm: ['shopkeeper', 'customer', 'ca_auditor', 'support', 'marketing', 'sales'],
    });
  });

  it('defines a public desktop client with PKCE and the API audience', () => {
    if (!isRecord(realmExport) || !isUnknownArray(realmExport.clients)) {
      throw new Error('Keycloak realm export has no clients array');
    }

    const desktopClient = realmExport.clients.find(
      (client) => isRecord(client) && client.clientId === 'khatavani-desktop',
    );
    if (!isRecord(desktopClient)) {
      throw new Error('Keycloak desktop client is missing');
    }

    expect(desktopClient.publicClient).toBe(true);
    expect(desktopClient.standardFlowEnabled).toBe(true);
    expect(desktopClient.implicitFlowEnabled).toBe(false);
    expect(desktopClient.directAccessGrantsEnabled).toBe(false);
    expect(desktopClient.serviceAccountsEnabled).toBe(false);
    expect(desktopClient.redirectUris).toEqual(['http://localhost:4200']);
    expect(desktopClient.webOrigins).toEqual(['http://localhost:4200']);
    expect(desktopClient.attributes).toEqual({
      'pkce.code.challenge.method': 'S256',
    });
    expect('secret' in desktopClient).toBe(false);

    if (!isUnknownArray(desktopClient.protocolMappers)) {
      throw new Error('Keycloak desktop client has no protocol mappers');
    }

    const audienceMapper = desktopClient.protocolMappers.find(
      (mapper) => isRecord(mapper) && mapper.name === 'api-audience',
    );
    if (!isRecord(audienceMapper) || !isRecord(audienceMapper.config)) {
      throw new Error('Keycloak desktop client has no API audience mapper');
    }

    expect(audienceMapper.config['included.client.audience']).toBe('khatavani-api');
    expect(audienceMapper.config['access.token.claim']).toBe('true');
    expect(audienceMapper.config['id.token.claim']).toBe('false');
  });
});
