import {
  Injectable, NotFoundException, ForbiddenException, BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { EmailService } from '../email/email.service';
import { ChatRoom } from './entities/chat-room.entity';
import { ChatMessage } from './entities/chat-message.entity';
import { ChatReaction } from './entities/chat-reaction.entity';
import { ChatReport } from './entities/chat-report.entity';
import { ChatBan } from './entities/chat-ban.entity';
import { filterMessageContent, isAllowedReaction } from './chat-filter.util';
import { isChatRoomPublic } from '../../config/sports.config';

/** Rooms where only admins can post; everyone can read and react. */
const READ_ONLY_ROOM_SLUGS = new Set(['announcements']);

@Injectable()
export class ChatService {
  constructor(
    @InjectRepository(ChatRoom)    private roomRepo: Repository<ChatRoom>,
    @InjectRepository(ChatMessage) private msgRepo: Repository<ChatMessage>,
    @InjectRepository(ChatReaction) private reactionRepo: Repository<ChatReaction>,
    @InjectRepository(ChatReport)  private reportRepo: Repository<ChatReport>,
    @InjectRepository(ChatBan)     private banRepo: Repository<ChatBan>,
    private dataSource: DataSource,
    private emailService: EmailService,
  ) {}

  /** Users active in last N minutes are considered "online" */
  private readonly ACTIVE_WINDOW_MINUTES = 15;
  private presenceCache: {
    data: { totalOnline: number; membersOnline: number; tipstersOnline: number };
    expiresAt: number;
  } | null = null;

  // ─── Rooms ───────────────────────────────────────────────────────────────

  async getRooms(): Promise<any[]> {
    const rooms = await this.roomRepo.find({
      where: { isActive: true },
      order: { sortOrder: 'ASC' },
    });
    return this.withRoomActivity(rooms.filter((r) => isChatRoomPublic(r.slug)));
  }

  /** All rooms for admin management, including hidden sport rooms. */
  async getAdminRooms(): Promise<any[]> {
    const rooms = await this.roomRepo.find({
      order: { sortOrder: 'ASC' },
    });
    return this.withRoomActivity(rooms);
  }

  /** Real online logged-in members & tipsters (visitor sessions, heartbeats, or recent chat), cached 20s */
  async getPresenceSummary(): Promise<{
    totalOnline: number;
    membersOnline: number;
    tipstersOnline: number;
  }> {
    if (this.presenceCache && this.presenceCache.expiresAt > Date.now()) {
      return this.presenceCache.data;
    }
    const activeSince = new Date(Date.now() - this.ACTIVE_WINDOW_MINUTES * 60 * 1000);
    const [row] = await this.dataSource.query(
      `
      WITH active_ids AS (
        SELECT DISTINCT user_id FROM visitor_sessions
        WHERE user_id IS NOT NULL AND created_at >= $1
        UNION
        SELECT DISTINCT user_id FROM analytics_events
        WHERE event_type = 'heartbeat' AND user_id IS NOT NULL AND created_at >= $1
        UNION
        SELECT DISTINCT user_id FROM chat_messages
        WHERE is_deleted = FALSE AND user_id IS NOT NULL AND created_at >= $1
      )
      SELECT
        COUNT(*) FILTER (WHERE u.role != 'admin')::int AS "membersOnline",
        COUNT(*) FILTER (WHERE u.role = 'tipster')::int AS "tipstersOnline"
      FROM active_ids a
      JOIN users u ON u.id = a.user_id
      `,
      [activeSince],
    );
    const membersOnline = Number(row?.membersOnline ?? 0);
    const tipstersOnline = Number(row?.tipstersOnline ?? 0);
    const data = { totalOnline: membersOnline, membersOnline, tipstersOnline };
    this.presenceCache = { data, expiresAt: Date.now() + 20_000 };
    return data;
  }

  /** Total distinct users who sent a message in a public room in the last N minutes */
  async getTotalActiveOnline(): Promise<number> {
    const { totalOnline } = await this.getPresenceSummary();
    return totalOnline;
  }

  async getRoom(idOrSlug: string): Promise<ChatRoom> {
    const isNum = /^\d+$/.test(idOrSlug);
    const where = isNum ? { id: parseInt(idOrSlug) } : { slug: idOrSlug };
    const room = await this.roomRepo.findOne({ where });
    if (!room) throw new NotFoundException('This chat room does not exist.');
    return room;
  }

  /** Public community lookup — hidden sport rooms 404 like they were never listed. */
  async getPublicRoom(idOrSlug: string): Promise<ChatRoom> {
    const room = await this.getRoom(idOrSlug);
    if (!room.isActive || !isChatRoomPublic(room.slug)) {
      throw new NotFoundException('This chat room does not exist.');
    }
    return room;
  }

  // ─── Messages ────────────────────────────────────────────────────────────

  async getMessages(roomIdOrSlug: string, limit = 100, beforeId?: number): Promise<any[]> {
    const room = await this.getPublicRoom(roomIdOrSlug);

    let query = this.dataSource
      .createQueryBuilder(ChatMessage, 'm')
      .leftJoin('m.user', 'u')
      .addSelect(['u.id', 'u.username', 'u.role', 'u.avatar', 'u.countryCode', 'u.flagEmoji'])
      .where('m.room_id = :roomId AND m.is_deleted = false', { roomId: room.id });

    if (beforeId) {
      query = query.andWhere('m.id < :beforeId', { beforeId });
    }

    const messages = await query
      .orderBy('m.id', 'DESC')
      .take(Math.min(limit, 100))
      .getMany();

    // Get reaction summaries in one query
    const msgIds = messages.map((m) => m.id);
    if (msgIds.length === 0) return [];

    const reactions = await this.dataSource.query(`
      SELECT message_id, emoji, COUNT(*) as count
      FROM chat_reactions
      WHERE message_id = ANY($1)
      GROUP BY message_id, emoji
    `, [msgIds]);

    const reactionMap: Record<number, Record<string, number>> = {};
    for (const r of reactions) {
      if (!reactionMap[r.message_id]) reactionMap[r.message_id] = {};
      reactionMap[r.message_id][r.emoji] = parseInt(r.count);
    }

    return messages
      .reverse()
      .map((m) => ({
        id: m.id,
        roomId: m.roomId,
        content: m.content,
        isFlagged: m.isFlagged,
        createdAt: m.createdAt,
        user: {
          id: m.user?.id,
          username: m.user?.username,
          role: m.user?.role,
          avatar: m.user?.avatar,
          countryCode: m.user?.countryCode,
          flagEmoji: m.user?.flagEmoji,
        },
        reactions: reactionMap[m.id] || {},
      }));
  }

  async getNewMessages(roomIdOrSlug: string, afterId: number): Promise<any[]> {
    const room = await this.getPublicRoom(roomIdOrSlug);

    const messages = await this.dataSource
      .createQueryBuilder(ChatMessage, 'm')
      .leftJoin('m.user', 'u')
      .addSelect(['u.id', 'u.username', 'u.role', 'u.avatar', 'u.countryCode', 'u.flagEmoji'])
      .where('m.room_id = :roomId AND m.is_deleted = false AND m.id > :afterId', {
        roomId: room.id,
        afterId,
      })
      .orderBy('m.id', 'ASC')
      .take(50)
      .getMany();

    const msgIds = messages.map((m) => m.id);
    if (msgIds.length === 0) return [];

    const reactions = await this.dataSource.query(`
      SELECT message_id, emoji, COUNT(*) as count
      FROM chat_reactions WHERE message_id = ANY($1) GROUP BY message_id, emoji
    `, [msgIds]);
    const reactionMap: Record<number, Record<string, number>> = {};
    for (const r of reactions) {
      if (!reactionMap[r.message_id]) reactionMap[r.message_id] = {};
      reactionMap[r.message_id][r.emoji] = parseInt(r.count);
    }

    return messages.map((m) => ({
      id: m.id, roomId: m.roomId, content: m.content,
      isFlagged: m.isFlagged, createdAt: m.createdAt,
      user: {
        id: m.user?.id, username: m.user?.username, role: m.user?.role, avatar: m.user?.avatar,
        countryCode: m.user?.countryCode, flagEmoji: m.user?.flagEmoji,
      },
      reactions: reactionMap[m.id] || {},
    }));
  }

  async sendMessage(userId: number, roomIdOrSlug: string, content: string): Promise<any> {
    const room = await this.getRoom(roomIdOrSlug);
    if (!isChatRoomPublic(room.slug)) {
      throw new NotFoundException('This chat room does not exist.');
    }
    if (!room.isActive) {
      throw new ForbiddenException('This chat room is currently closed. Please try again later.');
    }

    if (READ_ONLY_ROOM_SLUGS.has(room.slug)) {
      const [author] = await this.dataSource.query(`SELECT role FROM users WHERE id = $1`, [userId]);
      if (author?.role !== 'admin') {
        throw new ForbiddenException('Only the BetRollover team can post in this room.');
      }
    }

    // Check ban/mute
    await this.assertNotBanned(userId);

    // Rate limit: max 5 messages per 10 seconds
    const tooFast = await this.dataSource.query(`
      SELECT COUNT(*) as c FROM chat_messages
      WHERE user_id = $1 AND created_at > NOW() - INTERVAL '10 seconds'
    `, [userId]);
    if (parseInt(tooFast[0].c) >= 5) {
      throw new ForbiddenException('You\'re sending messages too quickly. Please wait a moment before sending another.');
    }

    const check = filterMessageContent(content);
    if (check.blocked && !check.strike) {
      throw new BadRequestException(check.reason || 'Your message was blocked.');
    }
    if (check.blocked) {
      // Track warning
      await this.dataSource.query(
        `UPDATE users SET chat_warnings = chat_warnings + 1 WHERE id = $1`,
        [userId],
      );
      // Auto-mute after 3 violations
      const [user] = await this.dataSource.query(
        `SELECT chat_warnings FROM users WHERE id = $1`, [userId],
      );
      if (user && parseInt(user.chat_warnings) >= 3) {
        await this.issueBan(userId, 'mute', 60, 'Auto-muted: repeated content violations', null);
      }
      throw new BadRequestException(check.reason || 'Your message was blocked. Please remove any links, contact details, or prohibited content.');
    }

    const message = this.msgRepo.create({ roomId: room.id, userId, content: content.trim() });
    const saved = await this.msgRepo.save(message);

    const [userRow] = await this.dataSource.query(
      `SELECT id, username, role, avatar, country_code as "countryCode", flag_emoji as "flagEmoji" FROM users WHERE id = $1`, [userId],
    );

    return {
      id: saved.id, roomId: room.id, content: saved.content,
      isFlagged: false, createdAt: saved.createdAt,
      user: userRow, reactions: {},
    };
  }

  // ─── Reactions ───────────────────────────────────────────────────────────

  async toggleReaction(userId: number, messageId: number, emoji: string): Promise<any> {
    if (!isAllowedReaction(emoji)) {
      throw new BadRequestException('Only 👍 ❤️ 😂 🔥 reactions are allowed.');
    }
    await this.assertVisibleMessage(messageId);
    await this.assertNotBanned(userId);

    const existing = await this.reactionRepo.findOne({
      where: { messageId, userId, emoji },
    });

    if (existing) {
      await this.reactionRepo.delete(existing.id);
    } else {
      await this.reactionRepo.save(this.reactionRepo.create({ messageId, userId, emoji }));
    }

    const rows = await this.dataSource.query(`
      SELECT emoji, COUNT(*) as count FROM chat_reactions
      WHERE message_id = $1 GROUP BY emoji
    `, [messageId]);

    return Object.fromEntries(rows.map((r: any) => [r.emoji, parseInt(r.count)]));
  }

  // ─── Reports ─────────────────────────────────────────────────────────────

  async reportMessage(userId: number, messageId: number, reason: string): Promise<void> {
    const msg = await this.assertVisibleMessage(messageId);
    if (msg.userId === userId) {
      throw new BadRequestException('You cannot report your own message.');
    }

    const alreadyReported = await this.reportRepo.findOne({ where: { messageId, reporterId: userId } });
    if (alreadyReported) return;
    try {
      await this.reportRepo.save(this.reportRepo.create({ messageId, reporterId: userId, reason: String(reason).slice(0, 100) }));
    } catch {
      return;
    }

    // Increment flagged_count; auto-flag at threshold 3
    const [updated] = await this.dataSource.query(
      `UPDATE chat_messages SET flagged_count = flagged_count + 1,
       is_flagged = CASE WHEN flagged_count + 1 >= 3 THEN TRUE ELSE is_flagged END
       WHERE id = $1
       RETURNING flagged_count, is_flagged, content, user_id`,
      [messageId],
    );

    // Notify admins when message becomes flagged
    if (updated?.is_flagged) {
      this.emailService.sendAdminNotification({
        subject: '🚩 Chat message auto-flagged for review',
        message: `A chat message has been reported ${updated.flagged_count} times and flagged for review.\n\nMessage: "${updated.content}"\n\nPlease review it in the Admin Chat panel.`,
        link: `${process.env.APP_URL || 'http://localhost:6002'}/admin/chat`,
      }).catch(() => {});
    }
  }

  // ─── Admin actions ───────────────────────────────────────────────────────

  async adminDeleteMessage(adminId: number, messageId: number, reason?: string): Promise<void> {
    const msg = await this.msgRepo.findOne({ where: { id: messageId } });
    if (!msg) throw new NotFoundException('This message could not be found.');
    await this.msgRepo.update(messageId, {
      isDeleted: true,
      deletedBy: adminId,
      deletedReason: reason || 'Removed by admin',
    });
    await this.dataSource.query(`UPDATE chat_reports SET is_reviewed = TRUE, reviewed_by = $2, reviewed_at = NOW() WHERE message_id = $1 AND is_reviewed = FALSE`, [messageId, adminId]);
    await this.dataSource.query(`UPDATE chat_rooms SET pinned_message_id = NULL WHERE pinned_message_id = $1`, [messageId]);
  }

  /** Keep a reported message: clear its flag and mark its reports reviewed. */
  async dismissFlag(adminId: number, messageId: number): Promise<void> {
    const msg = await this.msgRepo.findOne({ where: { id: messageId } });
    if (!msg) throw new NotFoundException('This message could not be found.');
    await this.dataSource.query(
      `UPDATE chat_messages SET is_flagged = FALSE, flagged_count = 0 WHERE id = $1`,
      [messageId],
    );
    await this.dataSource.query(`UPDATE chat_reports SET is_reviewed = TRUE, reviewed_by = $2, reviewed_at = NOW() WHERE message_id = $1 AND is_reviewed = FALSE`, [messageId, adminId]);
  }

  async resetWarnings(userId: number): Promise<void> {
    await this.dataSource.query(`UPDATE users SET chat_warnings = 0 WHERE id = $1`, [userId]);
  }

  /** Resolve a user by numeric ID or username (case-insensitive), for admin actions typed by hand. */
  async resolveUser(identifier: string | number): Promise<{ id: number; username: string; role: string }> {
    const raw = String(identifier ?? '').trim().replace(/^@/, '');
    if (!raw) throw new BadRequestException('Enter a username or user ID.');
    const [user] = /^\d+$/.test(raw)
      ? await this.dataSource.query(`SELECT id, username, role FROM users WHERE id = $1`, [parseInt(raw, 10)])
      : await this.dataSource.query(`SELECT id, username, role FROM users WHERE LOWER(username) = LOWER($1)`, [raw]);
    if (!user) throw new NotFoundException(`No user found for "${raw}".`);
    return user;
  }

  async adminIssueBan(
    identifier: string | number,
    type: 'mute' | 'ban',
    durationMinutes: number | null,
    reason: string,
    adminId: number,
  ): Promise<{ userId: number; username: string }> {
    if (type !== 'mute' && type !== 'ban') throw new BadRequestException('Choose mute or ban.');
    const user = await this.resolveUser(identifier);
    if (user.role === 'admin') throw new BadRequestException('Admins cannot be muted or banned.');
    const minutes = durationMinutes && durationMinutes > 0 ? Math.min(durationMinutes, 525_600) : null;
    if (type === 'mute' && !minutes) throw new BadRequestException('Mutes need a duration.');
    await this.issueBan(user.id, type, minutes, (reason || 'Admin action').slice(0, 255), adminId);
    return { userId: user.id, username: user.username };
  }

  async getAdminOverview(): Promise<any> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const [presence, [counts]] = await Promise.all([
      this.getPresenceSummary(),
      this.dataSource.query(
        `SELECT
           (SELECT COUNT(*) FROM chat_messages WHERE is_deleted = FALSE AND created_at >= $1)::int AS "messagesToday",
           (SELECT COUNT(DISTINCT user_id) FROM chat_messages WHERE is_deleted = FALSE AND created_at >= $1)::int AS "chattersToday",
           (SELECT COUNT(*) FROM chat_messages WHERE is_flagged = TRUE AND is_deleted = FALSE)::int AS "flaggedOpen",
           (SELECT COUNT(*) FROM chat_reports WHERE created_at >= $1)::int AS "reportsToday",
           (SELECT COUNT(*) FROM chat_bans WHERE is_active = TRUE AND (expires_at IS NULL OR expires_at > NOW()))::int AS "activeBans"`,
        [today],
      ),
    ]);
    return { ...presence, ...counts };
  }

  /** Recent messages for any room (including hidden sport rooms) for proactive moderation. */
  async getAdminRoomMessages(roomIdOrSlug: string, beforeId?: number): Promise<any> {
    const room = await this.getRoom(roomIdOrSlug);
    const rows = await this.dataSource.query(
      `SELECT m.id, m.content, m.created_at AS "createdAt", m.is_flagged AS "isFlagged",
              m.flagged_count AS "flaggedCount", m.is_deleted AS "isDeleted",
              u.id AS "userId", u.username, u.role, u.chat_warnings AS "chatWarnings"
       FROM chat_messages m
       LEFT JOIN users u ON u.id = m.user_id
       WHERE m.room_id = $1 AND ($2::int IS NULL OR m.id < $2)
       ORDER BY m.id DESC
       LIMIT 50`,
      [room.id, beforeId ?? null],
    );
    return { room: { id: room.id, slug: room.slug, name: room.name, pinnedMessageId: room.pinnedMessageId ?? null }, messages: rows };
  }

  async pinMessage(adminId: number, roomIdOrSlug: string, messageId: number): Promise<void> {
    const room = await this.getRoom(roomIdOrSlug);
    await this.roomRepo.update(room.id, { pinnedMessageId: messageId });
  }

  async unpinMessage(adminId: number, roomIdOrSlug: string): Promise<void> {
    const room = await this.getRoom(roomIdOrSlug);
    await this.dataSource.query(`UPDATE chat_rooms SET pinned_message_id = NULL WHERE id = $1`, [room.id]);
  }

  async issueBan(
    userId: number,
    type: 'mute' | 'ban',
    durationMinutes: number | null,
    reason: string,
    adminId: number | null,
  ): Promise<void> {
    // Expire existing active bans of same type
    await this.dataSource.query(
      `UPDATE chat_bans SET is_active = FALSE WHERE user_id = $1 AND ban_type = $2 AND is_active = TRUE`,
      [userId, type],
    );

    const expiresAt = durationMinutes
      ? new Date(Date.now() + durationMinutes * 60 * 1000)
      : null;

    const ban = new ChatBan();
    ban.userId = userId;
    ban.banType = type;
    ban.reason = reason;
    ban.expiresAt = expiresAt ?? undefined;
    ban.bannedBy = adminId ?? undefined;
    ban.isActive = true;
    await this.banRepo.save(ban);
  }

  async liftBan(userId: number): Promise<void> {
    await this.dataSource.query(
      `UPDATE chat_bans SET is_active = FALSE WHERE user_id = $1 AND is_active = TRUE`,
      [userId],
    );
  }

  async getAdminFlaggedMessages(page = 1): Promise<any> {
    const limit = 20;
    const offset = (page - 1) * limit;

    const rows = await this.dataSource.query(`
      SELECT m.id, m.content, m.flagged_count, m.created_at, m.room_id,
             u.id as user_id, u.username, u.chat_warnings,
             r.name as room_name,
             (SELECT COUNT(*) FROM chat_reports cr WHERE cr.message_id = m.id AND cr.is_reviewed = FALSE) as report_count
      FROM chat_messages m
      JOIN users u ON u.id = m.user_id
      JOIN chat_rooms r ON r.id = m.room_id
      WHERE m.is_flagged = TRUE AND m.is_deleted = FALSE
      ORDER BY m.flagged_count DESC, m.created_at DESC
      LIMIT $1 OFFSET $2
    `, [limit, offset]);

    const [{ total }] = await this.dataSource.query(
      `SELECT COUNT(*) as total FROM chat_messages WHERE is_flagged = TRUE AND is_deleted = FALSE`,
    );

    return { data: rows, total: parseInt(total), page, pages: Math.ceil(parseInt(total) / limit) };
  }

  async getAdminBans(page = 1): Promise<any> {
    const limit = 20;
    const offset = (page - 1) * limit;

    const where = `b.is_active = TRUE AND (b.expires_at IS NULL OR b.expires_at > NOW())`;
    const rows = await this.dataSource.query(`
      SELECT b.id, b.ban_type, b.reason, b.expires_at, b.is_active, b.created_at,
             u.id as user_id, u.username, u.chat_warnings
      FROM chat_bans b
      JOIN users u ON u.id = b.user_id
      WHERE ${where}
      ORDER BY b.created_at DESC
      LIMIT $1 OFFSET $2
    `, [limit, offset]);
    const [{ total }] = await this.dataSource.query(`SELECT COUNT(*)::int AS total FROM chat_bans b WHERE ${where}`);

    return { data: rows, total, page, pages: Math.max(1, Math.ceil(total / limit)) };
  }

  async updateRoom(
    adminId: number,
    roomId: number,
    dto: { name?: string; description?: string; icon?: string; isActive?: boolean; sortOrder?: number },
  ): Promise<ChatRoom | null> {
    const room = await this.roomRepo.findOne({ where: { id: roomId } });
    if (!room) throw new NotFoundException('This chat room does not exist.');
    const patch: Partial<ChatRoom> = {};
    if (typeof dto.name === 'string') {
      const name = dto.name.trim();
      if (!name || name.length > 100) throw new BadRequestException('Room name must be 1–100 characters.');
      patch.name = name;
    }
    if (typeof dto.description === 'string') patch.description = dto.description.trim().slice(0, 255);
    if (typeof dto.icon === 'string' && dto.icon.trim()) patch.icon = dto.icon.trim().slice(0, 10);
    if (typeof dto.isActive === 'boolean') patch.isActive = dto.isActive;
    if (Number.isInteger(dto.sortOrder)) patch.sortOrder = dto.sortOrder as number;
    if (Object.keys(patch).length) await this.roomRepo.update(roomId, patch);
    return this.roomRepo.findOne({ where: { id: roomId } });
  }

  async pinMessageChecked(roomIdOrSlug: string, messageId: number): Promise<void> {
    const room = await this.getRoom(roomIdOrSlug);
    const msg = await this.msgRepo.findOne({ where: { id: messageId } });
    if (!msg || msg.isDeleted || msg.roomId !== room.id) {
      throw new BadRequestException('That message is not in this room.');
    }
    await this.roomRepo.update(room.id, { pinnedMessageId: messageId });
  }

  // ─── Private helpers ─────────────────────────────────────────────────────

  private async publicRoomIds(): Promise<number[]> {
    const rooms = await this.roomRepo.find({ where: { isActive: true } });
    return rooms.filter((r) => isChatRoomPublic(r.slug)).map((r) => r.id);
  }

  private async withRoomActivity(rooms: ChatRoom[]): Promise<any[]> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const activeSince = new Date(Date.now() - this.ACTIVE_WINDOW_MINUTES * 60 * 1000);

    const [todayCounts, activePerRoom] = await Promise.all([
      this.dataSource.query(`
        SELECT room_id, COUNT(*) as count
        FROM chat_messages
        WHERE is_deleted = FALSE AND created_at >= $1
        GROUP BY room_id
      `, [today]),
      this.dataSource.query(`
        SELECT room_id, COUNT(DISTINCT user_id) as count
        FROM chat_messages
        WHERE is_deleted = FALSE AND created_at >= $1 AND user_id IS NOT NULL
        GROUP BY room_id
      `, [activeSince]),
    ]);

    const todayMap = Object.fromEntries(todayCounts.map((r: any) => [r.room_id, parseInt(r.count)]));
    const activeMap = Object.fromEntries(activePerRoom.map((r: any) => [r.room_id, parseInt(r.count)]));

    const pinnedIds = rooms.map((r) => r.pinnedMessageId).filter((id): id is number => !!id);
    const pinnedRows: { id: number; content: string; username: string }[] = pinnedIds.length
      ? await this.dataSource.query(
          `SELECT m.id, m.content, u.username FROM chat_messages m
           LEFT JOIN users u ON u.id = m.user_id
           WHERE m.id = ANY($1) AND m.is_deleted = FALSE`,
          [pinnedIds],
        )
      : [];
    const pinnedMap = Object.fromEntries(pinnedRows.map((p) => [p.id, p]));

    return rooms.map((r) => ({
      ...r,
      todayMessages: todayMap[r.id] || 0,
      activeInRoom: activeMap[r.id] || 0,
      pinnedMessage: r.pinnedMessageId ? pinnedMap[r.pinnedMessageId] ?? null : null,
    }));
  }

  private async assertVisibleMessage(messageId: number): Promise<ChatMessage> {
    const msg = Number.isFinite(messageId)
      ? await this.msgRepo.findOne({ where: { id: messageId }, relations: ['room'] })
      : null;
    if (!msg || msg.isDeleted || (msg.room && !isChatRoomPublic(msg.room.slug))) {
      throw new NotFoundException('This message could not be found.');
    }
    return msg;
  }

  private async assertNotBanned(userId: number): Promise<void> {
    const [ban] = await this.dataSource.query(`
      SELECT ban_type, expires_at FROM chat_bans
      WHERE user_id = $1 AND is_active = TRUE
        AND (expires_at IS NULL OR expires_at > NOW())
      LIMIT 1
    `, [userId]);

    if (ban) {
      const expiry = ban.expires_at
        ? `until ${new Date(ban.expires_at).toLocaleString()}`
        : 'permanently';
      if (ban.ban_type === 'mute') {
        throw new ForbiddenException(`You are temporarily muted from this chat. ${expiry}`);
      } else {
        throw new ForbiddenException(`Your chat access has been suspended. ${expiry}`);
      }
    }

    // Auto-expire past bans in background
    this.dataSource.query(
      `UPDATE chat_bans SET is_active = FALSE WHERE user_id = $1 AND expires_at < NOW() AND is_active = TRUE`,
      [userId],
    ).catch(() => {});
  }
}
