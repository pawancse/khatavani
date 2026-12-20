import { ConfigService } from '@nestjs/config';
import { UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import jwt from 'jsonwebtoken';
import jwks from 'jwks-rsa';
import * as crypto from 'node:crypto';
import { KeycloakAuthGuard, type AuthenticatedRequest } from './keycloak-auth.guard';
import { PUBLIC_ROUTE_METADATA } from '../decorators/public.decorator';

const ISSUER = 'http://localhost:8080/realms/khatavani';

/** Minimal in-memory JWKS server double for the guard's client. */
const signingKey = cryptoKeyPair();
const jwksClientDouble = {
  getSigningKey: jest.fn().mockResolvedValue({
    getPublicKey: () => signingKey.publicKeyPem,
  }),
};

function cryptoKeyPair(): { publicKeyPem: string; privateKeyPem: string } {
  const { generateKeyPairSync } = crypto;
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  return {
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
}

function makeContext(
  request: Partial<AuthenticatedRequest>,
  handler: object = function defaultHandler() {},
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
    getHandler: () => handler,
    getClass: () => KeycloakAuthGuard,
  } as unknown as ExecutionContext;
}

function makeConfig(overrides: Record<string, string> = {}): ConfigService {
  return new ConfigService({
    KEYCLOAK_URL: 'http://localhost:8080',
    KEYCLOAK_REALM: 'khatavani',
    KEYCLOAK_CLIENT_ID: 'khatavani-api',
    ...overrides,
  });
}

function signToken(payload: Record<string, unknown>, kid = 'test-kid'): string {
  return jwt.sign({ typ: 'Bearer', ...payload }, signingKey.privateKeyPem, {
    algorithm: 'RS256',
    keyid: kid,
    issuer: ISSUER,
    audience: 'khatavani-api',
  });
}

jest.mock('jwks-rsa', () => ({
  __esModule: true,
  default: jest.fn(() => jwksClientDouble),
}));

describe('KeycloakAuthGuard', () => {
  let guard: KeycloakAuthGuard;

  beforeEach(() => {
    jest.clearAllMocks();
    jwksClientDouble.getSigningKey.mockResolvedValue({
      getPublicKey: () => signingKey.publicKeyPem,
    });
    guard = new KeycloakAuthGuard(makeConfig(), new Reflector());
  });

  describe('construction', () => {
    it('should throw when KEYCLOAK_URL is missing', () => {
      expect(
        () => new KeycloakAuthGuard(makeConfig({ KEYCLOAK_URL: '' }), new Reflector()),
      ).toThrow('Missing required configuration: KEYCLOAK_URL');
    });

    it('should throw when KEYCLOAK_REALM is missing', () => {
      expect(
        () => new KeycloakAuthGuard(makeConfig({ KEYCLOAK_REALM: '' }), new Reflector()),
      ).toThrow('Missing required configuration: KEYCLOAK_REALM');
    });

    it('should throw when KEYCLOAK_CLIENT_ID is missing', () => {
      expect(
        () => new KeycloakAuthGuard(makeConfig({ KEYCLOAK_CLIENT_ID: '' }), new Reflector()),
      ).toThrow('Missing required configuration: KEYCLOAK_CLIENT_ID');
    });

    it('should strip trailing slashes from KEYCLOAK_URL', () => {
      const clientSpy = jest.mocked(jwks);
      new KeycloakAuthGuard(
        makeConfig({ KEYCLOAK_URL: 'http://localhost:8080/' }),
        new Reflector(),
      );
      expect(clientSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          jwksUri: `${ISSUER}/protocol/openid-connect/certs`,
        }),
      );
    });
  });

  describe('canActivate', () => {
    it('allows explicitly public routes without an Authorization header', async () => {
      const handler = function publicHandler(): void {};
      Reflect.defineMetadata(PUBLIC_ROUTE_METADATA, true, handler);
      const request: Partial<AuthenticatedRequest> = { headers: {} };

      await expect(guard.canActivate(makeContext(request, handler))).resolves.toBe(true);
    });

    it('should attach the decoded payload to request.user on a valid token', async () => {
      const token = signToken({
        sub: 'user-1',
        realm_access: { roles: ['shopkeeper'] },
        shop_id: 'shop-1',
      });
      const request: Partial<AuthenticatedRequest> = {
        headers: { authorization: `Bearer ${token}` },
      };

      await expect(guard.canActivate(makeContext(request))).resolves.toBe(true);
      expect(request.user).toMatchObject({
        sub: 'user-1',
        realm_access: { roles: ['shopkeeper'] },
        shop_id: 'shop-1',
      });
    });

    it('should reject when the Authorization header is missing', async () => {
      const request: Partial<AuthenticatedRequest> = { headers: {} };
      await expect(guard.canActivate(makeContext(request))).rejects.toThrow(UnauthorizedException);
    });

    it('should reject a non-Bearer Authorization header', async () => {
      const request: Partial<AuthenticatedRequest> = {
        headers: { authorization: 'Basic dXNlcjpwYXNz' },
      };
      await expect(guard.canActivate(makeContext(request))).rejects.toThrow(UnauthorizedException);
    });

    it('should reject a malformed token', async () => {
      const request: Partial<AuthenticatedRequest> = {
        headers: { authorization: 'Bearer not-a-jwt' },
      };
      await expect(guard.canActivate(makeContext(request))).rejects.toThrow(UnauthorizedException);
    });

    it('should reject a token signed with a non-RS256 algorithm', async () => {
      const token = jwt.sign({ sub: 'user-1' }, crypto.randomBytes(32), {
        algorithm: 'HS256',
        issuer: ISSUER,
      });
      const request: Partial<AuthenticatedRequest> = {
        headers: { authorization: `Bearer ${token}` },
      };
      await expect(guard.canActivate(makeContext(request))).rejects.toThrow(UnauthorizedException);
    });

    it('should reject a token whose kid is missing', async () => {
      const token = jwt.sign({ sub: 'user-1' }, signingKey.privateKeyPem, {
        algorithm: 'RS256',
        issuer: ISSUER,
      });
      const request: Partial<AuthenticatedRequest> = {
        headers: { authorization: `Bearer ${token}` },
      };
      await expect(guard.canActivate(makeContext(request))).rejects.toThrow(UnauthorizedException);
    });

    it('should reject a token signed by an unknown key', async () => {
      const token = signToken({ sub: 'user-1' }, 'unknown-kid');
      const request: Partial<AuthenticatedRequest> = {
        headers: { authorization: `Bearer ${token}` },
      };
      jwksClientDouble.getSigningKey.mockRejectedValueOnce(
        new Error('Unable to find a signing key'),
      );
      await expect(guard.canActivate(makeContext(request))).rejects.toThrow(UnauthorizedException);
    });

    it('should reject a token from a different issuer', async () => {
      const token = jwt.sign({ sub: 'user-1' }, signingKey.privateKeyPem, {
        algorithm: 'RS256',
        keyid: 'test-kid',
        issuer: 'http://evil.example.com/realms/khatavani',
      });
      const request: Partial<AuthenticatedRequest> = {
        headers: { authorization: `Bearer ${token}` },
      };
      await expect(guard.canActivate(makeContext(request))).rejects.toThrow(UnauthorizedException);
    });

    it('should reject an access token for a different audience', async () => {
      const token = jwt.sign({ sub: 'user-1', typ: 'Bearer' }, signingKey.privateKeyPem, {
        algorithm: 'RS256',
        keyid: 'test-kid',
        issuer: ISSUER,
        audience: 'another-client',
      });
      const request: Partial<AuthenticatedRequest> = {
        headers: { authorization: `Bearer ${token}` },
      };
      await expect(guard.canActivate(makeContext(request))).rejects.toThrow(UnauthorizedException);
    });

    it.each(['ID', 'Refresh', undefined])('should reject token type %s', async (typ) => {
      const token = signToken({ sub: 'user-1', typ });
      const request: Partial<AuthenticatedRequest> = {
        headers: { authorization: `Bearer ${token}` },
      };
      await expect(guard.canActivate(makeContext(request))).rejects.toThrow(UnauthorizedException);
    });

    it('should reject an expired token', async () => {
      const token = jwt.sign({ sub: 'user-1' }, signingKey.privateKeyPem, {
        algorithm: 'RS256',
        keyid: 'test-kid',
        issuer: ISSUER,
        expiresIn: '-1h',
      });
      const request: Partial<AuthenticatedRequest> = {
        headers: { authorization: `Bearer ${token}` },
      };
      await expect(guard.canActivate(makeContext(request))).rejects.toThrow(UnauthorizedException);
    });
  });
});
