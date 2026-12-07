import { Controller, Get, Post, Delete, Param, Query, NotFoundException, UseGuards, Res } from '@nestjs/common';
import type { Response } from 'express';
import { TipstersApiService, buildTipsterProfilePerformanceWindow } from './tipsters-api.service';
import { TipsterFollowService } from './tipster-follow.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OptionalJwtGuard } from '../auth/guards/optional-jwt.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';

const SORT_OPTIONS = ['roi', 'win_rate', 'total_profit', 'total_predictions', 'follower_count'] as const;
const ORDER_OPTIONS = ['asc', 'desc'] as const;

@Controller('tipsters')
export class TipstersController {
  constructor(
    private readonly tipstersApi: TipstersApiService,
    private readonly followService: TipsterFollowService,
  ) {}

  @Get('feed')
  @UseGuards(JwtAuthGuard)
  async getFeed(
    @CurrentUser() user: User,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    const limitVal = Math.min(Math.max(parseInt(limit || '20', 10) || 20, 1), 50);
    const offsetVal = Math.max(parseInt(offset || '0', 10) || 0, 0);
    return this.tipstersApi.getFeedFromFollowedTipsters(user.id, limitVal, offsetVal);
  }

  @Get('me/following')
  @UseGuards(JwtAuthGuard)
  async getFollowing(@CurrentUser() user: User) {
    return this.followService.getFollowedTipsters(user.id);
  }

  /** List users following this tipster (public; optional auth for follow-back state). */
  @Get(':username/followers')
  @UseGuards(OptionalJwtGuard)
  async getTipsterFollowers(
    @Param('username') username: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @CurrentUser() user?: User | null,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Vary', 'Authorization, Origin');
    const limitVal = Math.min(Math.max(parseInt(limit || '50', 10) || 50, 1), 100);
    const offsetVal = Math.max(parseInt(offset || '0', 10) || 0, 0);
    return this.followService.getFollowersOfTipster(username, user?.id, limitVal, offsetVal);
  }

  @Get()
  @UseGuards(OptionalJwtGuard)
  async getTipsters(
    @Query('limit') limit?: string,
    @Query('sort_by') sortBy?: string,
    @Query('order') order?: string,
    @Query('is_ai') isAi?: string,
    @Query('search') search?: string,
    @Query('sport') sport?: string,
    @CurrentUser() user?: User | null,
    @Res({ passthrough: true }) res: Response,
  ) {
    // Includes per-viewer is_following — do not share anonymous cached bodies.
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Vary', 'Authorization, Origin');
    const limitVal = Math.min(Math.max(parseInt(limit || '25', 10) || 25, 1), 100);
    const sortByVal = SORT_OPTIONS.includes(sortBy as any) ? sortBy! : 'roi';
    const orderVal = ORDER_OPTIONS.includes(order as any) ? order! : 'desc';
    const isAiVal = isAi === 'true' ? true : isAi === 'false' ? false : undefined;
    const sportVal = sport && sport !== 'all' ? sport.toLowerCase() : undefined;

    const tipsters = await this.tipstersApi.getTipsters({
      limit: limitVal,
      sortBy: sortByVal,
      order: orderVal as 'asc' | 'desc',
      isAi: isAiVal,
      userId: user?.id,
      search: search?.trim() || undefined,
      sport: sportVal,
    });
    return { total: tipsters.length, total_count: tipsters.length, tipsters };
  }

  /** Public: all active tipster usernames for XML sitemap (must stay above `:username`). */
  @Get('sitemap/usernames')
  async getSitemapUsernames() {
    return this.tipstersApi.listActiveTipsterUsernames();
  }

  @Get(':username')
  @UseGuards(OptionalJwtGuard)
  async getTipsterProfile(
    @Param('username') username: string,
    @Query('performance') performance: string | undefined,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @CurrentUser() user: User | null,
    @Res({ passthrough: true }) res: Response,
  ) {
    // Personalized (is_following); never let CF/browser reuse an anonymous body.
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Vary', 'Authorization, Origin');
    const window = buildTipsterProfilePerformanceWindow(performance, from, to);
    const profile = await this.tipstersApi.getTipsterProfile(username, window, user?.id);
    if (!profile) {
      throw new NotFoundException('Tipster not found');
    }
    if (user) {
      const isFollowing = await this.followService.isFollowing(user.id, profile.tipster.id);
      return { ...profile, is_following: isFollowing };
    }
    return { ...profile, is_following: false };
  }

  @Post(':username/follow')
  @UseGuards(JwtAuthGuard)
  async followTipster(
    @Param('username') username: string,
    @CurrentUser() user: User,
  ) {
    return this.followService.follow(user.id, username);
  }

  @Delete(':username/follow')
  @UseGuards(JwtAuthGuard)
  async unfollowTipster(
    @Param('username') username: string,
    @CurrentUser() user: User,
  ) {
    return this.followService.unfollow(user.id, username);
  }
}
