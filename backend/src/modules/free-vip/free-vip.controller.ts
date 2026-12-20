import { BadRequestException, Body, Controller, ForbiddenException, Get, Post, Put, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { isFreeVipEnabled } from '../../common/free-vip';
import { FreeVipService } from './free-vip.service';
import { FreeVipFlagService } from './free-vip-flag.service';

@Controller('free-vip')
export class FreeVipController {
  constructor(
    private readonly freeVip: FreeVipService,
    private readonly flag: FreeVipFlagService,
  ) {}

  /** Public: lets the web server follow the admin switch without a rebuild. */
  @Get('status')
  getStatus() {
    return { enabled: isFreeVipEnabled() };
  }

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

  @Get('admin/switch')
  @UseGuards(JwtAuthGuard)
  getSwitch(@CurrentUser() user: { id: number; role?: string }) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    return this.flag.getState();
  }

  @Put('admin/switch')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  setSwitch(@CurrentUser() user: { id: number; role?: string }, @Body() body: { enabled?: unknown }) {
    if (user.role !== 'admin') throw new ForbiddenException('Admin access required');
    if (typeof body?.enabled !== 'boolean') throw new BadRequestException('enabled must be true or false');
    return this.flag.setEnabled(body.enabled, user.id);
  }
}
