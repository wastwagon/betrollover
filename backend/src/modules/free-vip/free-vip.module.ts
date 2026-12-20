import { Module } from '@nestjs/common';
import { AccaGeneratorModule } from '../acca-generator/acca-generator.module';
import { TelegramModule } from '../telegram/telegram.module';
import { FreeVipController } from './free-vip.controller';
import { FreeVipFlagService } from './free-vip-flag.service';
import { FreeVipService } from './free-vip.service';

@Module({
  imports: [AccaGeneratorModule, TelegramModule],
  controllers: [FreeVipController],
  providers: [FreeVipService, FreeVipFlagService],
  exports: [FreeVipService, FreeVipFlagService],
})
export class FreeVipModule {}
