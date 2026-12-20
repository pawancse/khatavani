import { Injectable } from '@nestjs/common';
import type { User } from '@prisma/client';
import type { KeycloakTokenPayload } from '../../common/guards/keycloak-auth.guard';
import { PrismaService } from '../../database/prisma.service';

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  syncUser(profile: KeycloakTokenPayload): Promise<User> {
    const fullName = profile.name ?? profile.preferred_username;
    return this.prisma.user.upsert({
      where: { keycloakSub: profile.sub },
      update: {
        ...(profile.email !== undefined ? { email: profile.email } : {}),
        ...(fullName !== undefined ? { fullName } : {}),
      },
      create: {
        keycloakSub: profile.sub,
        ...(profile.email !== undefined ? { email: profile.email } : {}),
        ...(fullName !== undefined ? { fullName } : {}),
      },
    });
  }
}
