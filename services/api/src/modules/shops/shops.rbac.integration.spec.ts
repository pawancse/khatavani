import type { CanActivate, ExecutionContext, INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import { ShopRole } from '@prisma/client';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { AuthenticatedRequest } from '../../common/guards/keycloak-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { TenantGuard } from '../../common/guards/tenant.guard';
import { PrismaService } from '../../database/prisma.service';
import { ShopService } from './shop.service';
import { ShopsController } from './shops.controller';

const SHOP_ID = '123e4567-e89b-42d3-a456-426614174000';

describe('ShopsController role access (HTTP integration)', () => {
  let app: INestApplication | undefined;

  beforeAll(async () => {
    const authenticationGuard: CanActivate = {
      canActivate(context: ExecutionContext): boolean {
        const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
        request.user = {
          iss: 'http://localhost:8080/realms/khatavani',
          sub: 'customer-1',
          exp: 2_000_000_000,
          iat: 1_900_000_000,
          realm_access: { roles: ['customer'] },
        };
        return true;
      },
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [ShopsController],
      providers: [
        RolesGuard,
        TenantGuard,
        {
          provide: PrismaService,
          useValue: {
            shopUser: {
              findFirst: jest.fn().mockResolvedValue({
                shopId: SHOP_ID,
                role: ShopRole.CUSTOMER,
              }),
            },
          },
        },
        { provide: ShopService, useValue: {} },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalGuards(authenticationGuard);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('returns 403 when a customer attempts a shopkeeper-only update', async () => {
    if (app === undefined) {
      throw new Error('Test application was not initialized');
    }

    await request(app.getHttpServer() as Server)
      .patch(`/shops/${SHOP_ID}`)
      .send({ name: 'Unauthorized update' })
      .expect(403);
  });
});
