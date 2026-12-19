import {
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { ShopRole } from '@prisma/client';
import type { Request } from 'express';
import { decode, verify, type JwtHeader } from 'jsonwebtoken';
import jwks from 'jwks-rsa';
import { PUBLIC_ROUTE_METADATA } from '../decorators/public.decorator';

/**
 * Decoded Keycloak access-token payload attached to the request after
 * successful validation.
 */
export interface KeycloakTokenPayload {
  iss: string;
  sub: string;
  exp: number;
  iat: number;
  jti?: string;
  email?: string;
  name?: string;
  preferred_username?: string;
  realm_access?: { roles: string[] };
  resource_access?: Record<string, { roles: string[] }>;
  /**
   * Shop (tenant) identifier. Requires a Keycloak protocol mapper that maps
   * the user's `shop_id` attribute to this token claim (Phase 1, Task 8).
   */
  shop_id?: string;
}

/** Express request carrying a validated Keycloak token payload. */
export interface AuthenticatedRequest extends Request {
  user?: KeycloakTokenPayload;
  shopMembership?: {
    shopId: string;
    role: ShopRole;
  };
}

const BEARER_PATTERN = /^Bearer\s+(.+)$/i;
const REQUIRED_ALGORITHM = 'RS256';

/**
 * Validates the `Authorization: Bearer` token against the Keycloak realm's
 * JWKS endpoint (RS256 only) and attaches the decoded payload to
 * `request.user`.
 *
 * Run this guard before RolesGuard and TenantGuard:
 * `@UseGuards(KeycloakAuthGuard, RolesGuard, TenantGuard)`
 */
@Injectable()
export class KeycloakAuthGuard implements CanActivate {
  private readonly issuer: string;
  private readonly audience: string;
  private readonly jwksClient: ReturnType<typeof jwks>;

  constructor(
    configService: ConfigService,
    private readonly reflector: Reflector,
  ) {
    const realm = this.requireSetting(configService, 'KEYCLOAK_REALM');
    const baseUrl = this.requireSetting(configService, 'KEYCLOAK_URL').replace(/\/+$/, '');
    this.audience = this.requireSetting(configService, 'KEYCLOAK_CLIENT_ID');
    this.issuer = `${baseUrl}/realms/${realm}`;
    this.jwksClient = jwks({
      jwksUri: `${this.issuer}/protocol/openid-connect/certs`,
      cache: true,
      cacheMaxEntries: 5,
      cacheMaxAge: 600_000,
      rateLimit: true,
      jwksRequestsPerMinute: 10,
    });
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE_METADATA, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = this.extractBearerToken(request);
    const header = this.decodeTokenHeader(token);

    if (header.alg !== REQUIRED_ALGORITHM) {
      throw new UnauthorizedException('Unsupported token algorithm');
    }
    if (typeof header.kid !== 'string' || header.kid.length === 0) {
      throw new UnauthorizedException('Token header is missing a key id');
    }

    const signingKey = await this.fetchSigningKey(header.kid);
    const payload = this.verifyToken(token, signingKey);
    request.user = payload;
    return true;
  }

  private extractBearerToken(request: AuthenticatedRequest): string {
    const authorization = request.headers.authorization;
    if (typeof authorization !== 'string') {
      throw new UnauthorizedException('Missing Authorization header');
    }
    const match = BEARER_PATTERN.exec(authorization);
    if (match === null) {
      throw new UnauthorizedException('Authorization header must use the Bearer scheme');
    }
    return match[1];
  }

  private decodeTokenHeader(token: string): JwtHeader {
    const decoded = decode(token, { complete: true });
    if (decoded === null || typeof decoded.payload === 'string') {
      throw new UnauthorizedException('Malformed token');
    }
    return decoded.header;
  }

  private async fetchSigningKey(kid: string): Promise<string> {
    try {
      const signingKey = await this.jwksClient.getSigningKey(kid);
      return signingKey.getPublicKey();
    } catch (error) {
      throw new UnauthorizedException(
        `Token signature could not be validated: ${errorMessage(error)}`,
      );
    }
  }

  private verifyToken(token: string, publicKey: string): KeycloakTokenPayload {
    try {
      const payload = verify(token, publicKey, {
        algorithms: [REQUIRED_ALGORITHM],
        issuer: this.issuer,
        audience: this.audience,
      });
      if (typeof payload === 'string' || payload.typ !== 'Bearer') {
        throw new UnauthorizedException('An access token is required');
      }
      return payload as KeycloakTokenPayload;
    } catch (error) {
      throw new UnauthorizedException(`Token validation failed: ${errorMessage(error)}`);
    }
  }

  private requireSetting(configService: ConfigService, key: string): string {
    const value = configService.get<string>(key);
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new Error(`Missing required configuration: ${key}`);
    }
    return value.trim();
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'unknown error';
}
