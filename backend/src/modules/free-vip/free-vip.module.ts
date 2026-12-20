import { Module } from '@nestjs/common';
import { FreeVipController } from './free-vip.controller';
import { FreeVipService } from './free-vip.service';

@Module({
  controllers: [FreeVipController],
  providers: [FreeVipService],
  exports: [FreeVipService],
})
export class FreeVipModule {}
