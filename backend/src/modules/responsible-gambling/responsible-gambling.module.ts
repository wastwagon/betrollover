import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ResponsibleGamblingSettings } from './entities/responsible-gambling-settings.entity';
import { ResponsibleGamblingService } from './responsible-gambling.service';
import { ResponsibleGamblingController } from './responsible-gambling.controller';

@Module({
  imports: [TypeOrmModule.forFeature([ResponsibleGamblingSettings])],
  controllers: [ResponsibleGamblingController],
  providers: [ResponsibleGamblingService],
  exports: [ResponsibleGamblingService],
})
export class ResponsibleGamblingModule {}
