import { Body, Controller, ForbiddenException, Get, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { FreeVipService } from './free-vip.service';

@Controller('free-vip')
export class FreeVipController {
  constructor(private readonly freeVip: FreeVipService) {}

  @Get('track-record')
  getTrackRecord() {
    return this.freeVip.getTrackRecord();
  }

  @Get('waitlist/me')
  @UseGuards(JwtAuthGuard)
  getWaitlistStatus(@CurrentUser() user: { id: number }) {
    return this.freeVip.getWaitlistStatus(user.id);
  }

  @Post('waitlist')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  joinWaitlist(
    @CurrentUser() user: { id: number },
    @Body() body: { priceGhs?: number | null; source?: string | null },
  ) {
    return this.freeVip.joinWaitlist(user.id, body ?? {});
  }

  @Get('admin/metrics')
  @UseGuards(JwtAuthGuard)
  getAdminMetrics(@CurrentUser() user: { id: number; role?: string }, @Query('days') days?: string) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.freeVip.getAdminMetrics(days ? parseInt(days, 10) : 30);
  }
}
