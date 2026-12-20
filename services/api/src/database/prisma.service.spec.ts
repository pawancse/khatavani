import { Test, type TestingModule } from '@nestjs/testing';
import { PrismaService } from './prisma.service';

// Spy on the PrismaClient prototype methods so no real DB connection is made.
// We do this before importing PrismaService so the spies are in place when the
// service calls super.$connect() / super.$disconnect() during the test.
jest.mock('@prisma/client', () => {
  return {
    PrismaClient: class MockPrismaClient {
      $connect = jest.fn().mockResolvedValue(undefined);
      $disconnect = jest.fn().mockResolvedValue(undefined);
    },
  };
});

describe('PrismaService', () => {
  let service: PrismaService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [PrismaService],
    }).compile();

    service = module.get<PrismaService>(PrismaService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('onModuleInit', () => {
    it('should call $connect', async (): Promise<void> => {
      const connect = jest.spyOn(service, '$connect');
      await service.onModuleInit();
      expect(connect).toHaveBeenCalledTimes(1);
    });
  });

  describe('onModuleDestroy', () => {
    it('should call $disconnect', async (): Promise<void> => {
      const disconnect = jest.spyOn(service, '$disconnect');
      await service.onModuleDestroy();
      expect(disconnect).toHaveBeenCalledTimes(1);
    });
  });
});
