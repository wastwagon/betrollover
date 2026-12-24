import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EmailModule } from '../email/email.module';
import { AuditModule } from '../audit/audit.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ChatRoom } from './entities/chat-room.entity';
import { ChatMessage } from './entities/chat-message.entity';
import { ChatReaction } from './entities/chat-reaction.entity';
import { ChatReport } from './entities/chat-report.entity';
import { ChatBan } from './entities/chat-ban.entity';
import { ChatService } from './chat.service';
import { ChatController } from './chat.controller';
import { ChatLiveService } from './chat-live.service';
import { ChatDmService } from './chat-dm.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([ChatRoom, ChatMessage, ChatReaction, ChatReport, ChatBan]),
    EmailModule,
    AuditModule,
    NotificationsModule,
  ],
  providers: [ChatService, ChatLiveService, ChatDmService],
  controllers: [ChatController],
  exports: [ChatService],
})
export class ChatModule {}
