import { Global, Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module';
import { KeycloakAuthGuard } from './guards/keycloak-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { TenantGuard } from './guards/tenant.guard';

/**
 * Registers the auth guards as singleton providers so `@UseGuards(...)`
 * resolves shared instances (the Keycloak guard caches its JWKS client).
 *
 * The auth module registers KeycloakAuthGuard as a global guard. Applications
 * therefore require Keycloak configuration when the API starts.
 */
@Global()
@Module({
  imports: [PrismaModule],
  providers: [KeycloakAuthGuard, RolesGuard, TenantGuard],
  exports: [KeycloakAuthGuard, RolesGuard, TenantGuard],
})
export class CommonModule {}
