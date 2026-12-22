import { Body, Controller, Get, Post, Put, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import { ResponsibleGamblingService } from './responsible-gambling.service';

@Controller('responsible-gambling')
@UseGuards(JwtAuthGuard)
export class ResponsibleGamblingController {
  constructor(private readonly service: ResponsibleGamblingService) {}

  @Get('me')
  async me(@CurrentUser() user: User) {
    return this.service.getForUser(user.id);
  }

  @Put('limits')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async updateLimits(
    @CurrentUser() user: User,
    @Body() body: { daily?: number | null; weekly?: number | null; monthly?: number | null },
  ) {
    return this.service.updateLimits(user.id, body ?? {});
  }

  @Post('self-exclude')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  async selfExclude(@CurrentUser() user: User, @Body() body: { days: number }) {
    return this.service.selfExclude(user.id, Number(body?.days));
  }
}
