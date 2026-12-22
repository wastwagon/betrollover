import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NewsController } from './news.controller';
import { NewsService } from './news.service';
import { TransfersSyncService } from './transfers-sync.service';
import { NewsArticle } from './entities/news-article.entity';
import { ApiSettings } from '../admin/entities/api-settings.entity';
import { Fixture } from '../fixtures/entities/fixture.entity';
import { AccumulatorPick } from '../accumulators/entities/accumulator-pick.entity';
import { NotificationsModule } from '../notifications/notifications.module';

import { InjuriesSyncService } from './injuries-sync.service';
import { InjuryAlertsService } from './injury-alerts.service';
import { NewsSyncProbeService } from './news-sync-probe.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([NewsArticle, ApiSettings, Fixture, AccumulatorPick]),
    NotificationsModule,
  ],
  controllers: [NewsController],
  providers: [TransfersSyncService, InjuriesSyncService, InjuryAlertsService, NewsSyncProbeService, NewsService],
  exports: [TransfersSyncService, InjuriesSyncService, NewsSyncProbeService, NewsService],
})
export class NewsModule { }
