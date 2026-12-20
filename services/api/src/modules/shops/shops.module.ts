import { Module } from '@nestjs/common';
import { CommonModule } from '../../common/common.module';
import { PrismaModule } from '../../database/prisma.module';
import { ShopRepository } from './shop.repository';
import { ShopsController } from './shops.controller';
import { ShopService } from './shop.service';

@Module({
  imports: [CommonModule, PrismaModule],
  controllers: [ShopsController],
  providers: [ShopRepository, ShopService],
})
export class ShopsModule {}
