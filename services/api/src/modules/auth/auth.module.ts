import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { CommonModule } from '../../common/common.module';
import { KeycloakAuthGuard } from '../../common/guards/keycloak-auth.guard';
import { PrismaModule } from '../../database/prisma.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

@Module({
  imports: [CommonModule, PrismaModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    {
      provide: APP_GUARD,
      useExisting: KeycloakAuthGuard,
    },
  ],
})
export class AuthModule {}
