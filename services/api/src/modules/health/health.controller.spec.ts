import { Test, TestingModule } from '@nestjs/testing';
import { MemoryHealthIndicator, TerminusModule } from '@nestjs/terminus';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  let controller: HealthController;
  const memory = {
    checkHeap: jest
      .fn()
      .mockResolvedValue({ memory_heap: { status: 'up' as const } }),
    checkRSS: jest
      .fn()
      .mockResolvedValue({ memory_rss: { status: 'up' as const } }),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [TerminusModule],
      controllers: [HealthController],
    })
      .overrideProvider(MemoryHealthIndicator)
      .useValue(memory)
      .compile();

    controller = module.get<HealthController>(HealthController);
  });

  describe('check', () => {
    it('should be defined', () => {
      expect(controller).toBeDefined();
    });

    it('should return health status object', async () => {
      const result = await controller.check();
      expect(result).toHaveProperty('status');
      expect(memory.checkHeap).toHaveBeenCalledWith(
        'memory_heap',
        300 * 1024 * 1024,
      );
      expect(memory.checkRSS).toHaveBeenCalledWith(
        'memory_rss',
        512 * 1024 * 1024,
      );
    });
  });
});
