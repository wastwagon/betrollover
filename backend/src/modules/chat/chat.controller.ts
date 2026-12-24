import {
  Controller, Get, Post, Patch, Delete, Param, Body, Query,
  UseGuards, Request, HttpCode, HttpStatus, ForbiddenException, Req, Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { Audited } from '../audit/audited.decorator';
import { ChatService } from './chat.service';
import { ChatLiveService } from './chat-live.service';
import { ChatDmService } from './chat-dm.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OptionalJwtGuard } from '../auth/guards/optional-jwt.guard';
import { Throttle } from '@nestjs/throttler';
import { UserRole } from '../users/entities/user.entity';

@Controller('chat')
export class ChatController {
  constructor(
    private readonly chatService: ChatService,
    private readonly live: ChatLiveService,
    private readonly dms: ChatDmService,
  ) {}

  // ─── Public (read-only) ──────────────────────────────────────────────────

  @Get('presence')
  getPresence() {
    return this.chatService.getPresenceSummary();
  }

  @Get('presence/roster')
  getPresenceRoster(
    @Query('room') room?: string,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.chatService.getPresenceRoster(room || 'general', {
      q,
      limit: limit ? parseInt(limit, 10) : undefined,
      offset: offset ? parseInt(offset, 10) : undefined,
    });
  }

  @Get('presence/visibility')
  @UseGuards(JwtAuthGuard)
  getVisibility(@Request() req: any) {
    return this.chatService.getOnlineVisibility(req.user.id);
  }

  @Patch('presence/visibility')
  @UseGuards(JwtAuthGuard)
  setVisibility(@Body('showOnline') showOnline: boolean, @Request() req: any) {
    return this.chatService.setOnlineVisibility(req.user.id, showOnline !== false);
  }

  @Get('people/:username')
  @UseGuards(OptionalJwtGuard)
  getPerson(@Param('username') username: string, @Query('room') room: string, @Request() req: any) {
    return this.chatService.getPersonCard(username, req.user?.id ?? null, room || undefined);
  }

  @Post('presence/here')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { ttl: 60000, limit: 40 } })
  touchPresence(
    @Body('room') room: string,
    @Request() req: any,
  ) {
    return this.chatService.touchPresence(req.user.id, room || 'general');
  }

  @Post('presence/leave')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  leavePresence(@Request() req: any) {
    return this.chatService.leavePresence(req.user.id).then(() => undefined);
  }

  @Get('rooms')
  getRooms() {
    return this.chatService.getRooms();
  }

  @Get('rooms/:slug')
  getRoom(@Param('slug') slug: string) {
    return this.chatService.getPublicRoom(slug);
  }

  @Get('rooms/:slug/messages')
  getMessages(
    @Param('slug') slug: string,
    @Query('limit') limit?: string,
    @Query('before_id') beforeId?: string,
  ) {
    return this.chatService.getMessages(
      slug,
      limit ? parseInt(limit) : 100,
      beforeId ? parseInt(beforeId) : undefined,
    );
  }

  @Get('rooms/:slug/poll')
  pollNewMessages(
    @Param('slug') slug: string,
    @Query('after_id') afterId: string,
  ) {
    return this.chatService.getNewMessages(slug, parseInt(afterId) || 0);
  }

  @Get('rooms/:slug/typing')
  async listTyping(@Param('slug') slug: string) {
    const room = await this.chatService.getPublicRoom(slug);
    return { typing: await this.live.listTyping(room.slug) };
  }

  @Get('rooms/:slug/stream')
  async streamRoom(@Param('slug') slug: string, @Req() req: any, @Res() res: Response) {
    const room = await this.chatService.getPublicRoom(slug);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    const write = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    write('hello', { room: room.slug });
    const unsubscribe = this.live.subscribeRoom(room.slug, (event) => write(event.type, event.data));
    const ping = setInterval(() => {
      try { res.write(': ping\n\n'); } catch { /* client gone */ }
    }, 15000);
    const close = () => {
      clearInterval(ping);
      unsubscribe();
    };
    req.on('close', close);
  }

  @Post('rooms/:slug/typing')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { ttl: 10000, limit: 20 } })
  async markTyping(@Param('slug') slug: string, @Request() req: any) {
    const room = await this.chatService.getPublicRoom(slug);
    await this.chatService.assertCanChat(req.user.id);
    const identity = await this.chatService.typingIdentity(req.user.id);
    await this.live.markTyping({
      userId: req.user.id,
      username: identity.username,
      displayName: identity.displayName,
      room: room.slug,
    });
    return { ok: true };
  }

  @Get('rooms/:slug/read')
  @UseGuards(JwtAuthGuard)
  getRoomRead(@Param('slug') slug: string, @Request() req: any) {
    return this.chatService.getRoomRead(req.user.id, slug);
  }

  @Post('rooms/:slug/read')
  @UseGuards(JwtAuthGuard)
  markRoomRead(
    @Param('slug') slug: string,
    @Body('messageId') messageId: number,
    @Request() req: any,
  ) {
    return this.chatService.markRoomRead(req.user.id, slug, Number(messageId) || 0);
  }

  @Get('live')
  @UseGuards(JwtAuthGuard)
  streamUser(@Req() req: any, @Res() res: Response) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    const write = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    write('hello', { userId: req.user.id });
    const unsubscribe = this.live.subscribeUser(req.user.id, (event) => write(event.type, event.data));
    const ping = setInterval(() => {
      try { res.write(': ping\n\n'); } catch { /* client gone */ }
    }, 15000);
    req.on('close', () => {
      clearInterval(ping);
      unsubscribe();
    });
  }

  @Get('dms')
  @UseGuards(JwtAuthGuard)
  listDms(@Request() req: any) {
    return this.dms.listThreads(req.user.id);
  }

  @Post('dms')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  openDm(@Body('username') username: string, @Request() req: any) {
    return this.dms.openThread(req.user.id, username);
  }

  @Get('dms/:id/messages')
  @UseGuards(JwtAuthGuard)
  dmMessages(@Param('id') id: string, @Request() req: any) {
    return this.dms.listMessages(req.user.id, parseInt(id, 10));
  }

  @Post('dms/:id/messages')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { ttl: 10000, limit: 8 } })
  sendDm(
    @Param('id') id: string,
    @Body('content') content: string,
    @Request() req: any,
  ) {
    return this.dms.send(req.user.id, parseInt(id, 10), content);
  }

  @Post('dms/:id/read')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  readDm(@Param('id') id: string, @Request() req: any) {
    return this.dms.markRead(req.user.id, parseInt(id, 10));
  }

  // ─── Authenticated ───────────────────────────────────────────────────────

  @Post('rooms/:slug/messages')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { ttl: 10000, limit: 5 } })
  sendMessage(
    @Param('slug') slug: string,
    @Body('content') content: string,
    @Request() req: any,
  ) {
    return this.chatService.sendMessage(req.user.id, slug, content);
  }

  @Post('messages/:id/react')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { ttl: 5000, limit: 10 } })
  react(
    @Param('id') id: string,
    @Body('emoji') emoji: string,
    @Request() req: any,
  ) {
    return this.chatService.toggleReaction(req.user.id, parseInt(id), emoji);
  }

  @Post('messages/:id/report')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  report(
    @Param('id') id: string,
    @Body('reason') reason: string,
    @Request() req: any,
  ) {
    return this.chatService.reportMessage(req.user.id, parseInt(id), reason || 'spam');
  }

  // ─── Admin ───────────────────────────────────────────────────────────────

  @Audited('chat_message_deleted', 'chat_message')
  @Delete('admin/messages/:id')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  adminDelete(
    @Param('id') id: string,
    @Body('reason') reason: string,
    @Request() req: any,
  ) {
    this.assertAdmin(req.user);
    return this.chatService.adminDeleteMessage(req.user.id, parseInt(id), reason);
  }

  @Audited('chat_message_pinned', 'chat_room')
  @Post('admin/rooms/:slug/pin/:messageId')
  @UseGuards(JwtAuthGuard)
  pinMessage(
    @Param('slug') slug: string,
    @Param('messageId') messageId: string,
    @Request() req: any,
  ) {
    this.assertAdmin(req.user);
    return this.chatService.pinMessageChecked(slug, parseInt(messageId));
  }

  @Audited('chat_message_unpinned', 'chat_room')
  @Delete('admin/rooms/:slug/pin')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  unpinMessage(@Param('slug') slug: string, @Request() req: any) {
    this.assertAdmin(req.user);
    return this.chatService.unpinMessage(req.user.id, slug);
  }

  @Audited('chat_user_restricted', 'user')
  @Post('admin/users/:userId/ban')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  banUser(
    @Param('userId') userId: string,
    @Body() body: { type: 'mute' | 'ban'; duration?: number; reason?: string },
    @Request() req: any,
  ) {
    this.assertAdmin(req.user);
    return this.chatService
      .adminIssueBan(userId, body.type, body.duration ?? null, body.reason || '', req.user.id)
      .then(() => undefined);
  }

  @Audited('chat_restriction_lifted', 'user')
  @Delete('admin/users/:userId/ban')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  liftBan(@Param('userId') userId: string, @Request() req: any) {
    this.assertAdmin(req.user);
    return this.chatService.liftBan(parseInt(userId));
  }

  @Get('admin/overview')
  @UseGuards(JwtAuthGuard)
  getAdminOverview(@Request() req: any) {
    this.assertAdmin(req.user);
    return this.chatService.getAdminOverview();
  }

  @Get('admin/rooms/:slug/messages')
  @UseGuards(JwtAuthGuard)
  getAdminRoomMessages(
    @Param('slug') slug: string,
    @Query('before_id') beforeId: string,
    @Request() req: any,
  ) {
    this.assertAdmin(req.user);
    return this.chatService.getAdminRoomMessages(slug, beforeId ? parseInt(beforeId) : undefined);
  }

  @Audited('chat_flag_dismissed', 'chat_message')
  @Post('admin/messages/:id/dismiss')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  dismissFlag(@Param('id') id: string, @Request() req: any) {
    this.assertAdmin(req.user);
    return this.chatService.dismissFlag(req.user.id, parseInt(id));
  }

  @Audited('chat_user_restricted', 'user')
  @Post('admin/bans')
  @UseGuards(JwtAuthGuard)
  issueBanByIdentifier(
    @Body() body: { user: string; type: 'mute' | 'ban'; duration?: number | null; reason?: string },
    @Request() req: any,
  ) {
    this.assertAdmin(req.user);
    return this.chatService.adminIssueBan(body.user, body.type, body.duration ?? null, body.reason || '', req.user.id);
  }

  @Audited('chat_warnings_reset', 'user')
  @Post('admin/users/:userId/reset-warnings')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  resetWarnings(@Param('userId') userId: string, @Request() req: any) {
    this.assertAdmin(req.user);
    return this.chatService.resetWarnings(parseInt(userId));
  }

  @Get('admin/rooms')
  @UseGuards(JwtAuthGuard)
  getAdminRooms(@Request() req: any) {
    this.assertAdmin(req.user);
    return this.chatService.getAdminRooms();
  }

  @Get('admin/flagged')
  @UseGuards(JwtAuthGuard)
  getFlagged(@Query('page') page: string, @Request() req: any) {
    this.assertAdmin(req.user);
    return this.chatService.getAdminFlaggedMessages(page ? parseInt(page) : 1);
  }

  @Get('admin/bans')
  @UseGuards(JwtAuthGuard)
  getBans(@Query('page') page: string, @Request() req: any) {
    this.assertAdmin(req.user);
    return this.chatService.getAdminBans(page ? parseInt(page) : 1);
  }

  @Audited('chat_room_update', 'chat_room')
  @Patch('admin/rooms/:id')
  @UseGuards(JwtAuthGuard)
  updateRoom(
    @Param('id') id: string,
    @Body() body: { name?: string; description?: string; icon?: string; isActive?: boolean; sortOrder?: number },
    @Request() req: any,
  ) {
    this.assertAdmin(req.user);
    return this.chatService.updateRoom(req.user.id, parseInt(id), body);
  }

  // ─── Helper ──────────────────────────────────────────────────────────────

  private assertAdmin(user: any) {
    if (user.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Admin access required');
    }
  }
}
