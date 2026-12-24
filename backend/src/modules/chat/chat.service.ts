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
import { extractChatMentionUsernames } from './chat-mentions.util';
import { isChatRoomPublic } from '../../config/sports.config';
import { NotificationsService } from '../notifications/notifications.service';
import { ChatLiveService } from './chat-live.service';

/** Rooms where only admins can post; everyone can read and react. */
const READ_ONLY_ROOM_SLUGS = new Set(['announcements']);

export type PresenceRosterUser = {
  id: number;
  username: string;
  displayName: string;
  role: string;
  avatar: string | null;
  countryCode: string | null;
  flagEmoji: string | null;
  inRoom: boolean;
  lastSeen: string | null;
};

export type PresenceRoster = {
  room: string;
  totalOnline: number;
  inRoom: number;
  truncated: boolean;
  offset: number;
  users: PresenceRosterUser[];
};

export type PresenceSummary = {
  totalOnline: number;
  membersOnline: number;
  tipstersOnline: number;
  preview: Array<{ username: string; displayName: string }>;
};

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
    private notificationsService: NotificationsService,
    private live: ChatLiveService,
  ) {}

  /** Site activity older than this is no longer shown as online. Heartbeats arrive every 2 minutes. */
  private readonly ACTIVE_WINDOW_MINUTES = 5;
  /** Community page heartbeats older than this are no longer "in this room". */
  private readonly LIVE_WINDOW_SECONDS = 90;
  private readonly ROSTER_PAGE = 40;
  private readonly ROSTER_LIMIT = 60;
  private presenceCache: {
    data: PresenceSummary;
    expiresAt: number;
  } | null = null;
  private rosterCache = new Map<string, { data: PresenceRoster; expiresAt: number }>();
  private presenceTableReady: boolean | null = null;
  private onlineColumnReady: boolean | null = null;
  private roomReadsReady: boolean | null = null;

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

  /** Real online logged-in members & tipsters, cached briefly. Hidden members are omitted. */
  async getPresenceSummary(): Promise<PresenceSummary> {
    if (this.presenceCache && this.presenceCache.expiresAt > Date.now()) {
      return this.presenceCache.data;
    }
    const activeSince = new Date(Date.now() - this.ACTIVE_WINDOW_MINUTES * 60 * 1000);
    const visible = await this.onlineVisibilitySql('u');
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
        ${await this.presenceUnionSql('$1')}
      )
      SELECT
        COUNT(*) FILTER (WHERE u.role != 'admin')::int AS "membersOnline",
        COUNT(*) FILTER (WHERE u.role = 'tipster')::int AS "tipstersOnline"
      FROM active_ids a
      JOIN users u ON u.id = a.user_id
      WHERE u.status = 'active' ${visible}
      `,
      [activeSince],
    );
    const previewRows: Array<{ username: string; displayName: string | null }> = await this.dataSource.query(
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
        ${await this.presenceUnionSql('$1')}
      )
      SELECT u.username, u.display_name AS "displayName"
      FROM active_ids a
      JOIN users u ON u.id = a.user_id
      WHERE u.status = 'active' AND u.role != 'admin' ${visible}
      ORDER BY CASE u.role WHEN 'tipster' THEN 0 ELSE 1 END,
               LOWER(COALESCE(NULLIF(u.display_name, ''), u.username)) ASC
      LIMIT 3
      `,
      [activeSince],
    );
    const membersOnline = Number(row?.membersOnline ?? 0);
    const tipstersOnline = Number(row?.tipstersOnline ?? 0);
    const data: PresenceSummary = {
      totalOnline: membersOnline,
      membersOnline,
      tipstersOnline,
      preview: previewRows.map((person) => ({
        username: person.username,
        displayName: (person.displayName || person.username).trim() || person.username,
      })),
    };
    this.presenceCache = { data, expiresAt: Date.now() + 8_000 };
    return data;
  }

  /** Named online roster for the community page. Public identity only. */
  async getPresenceRoster(
    roomSlug = 'general',
    opts: { q?: string; limit?: number; offset?: number } = {},
  ): Promise<PresenceRoster> {
    const room = await this.getPublicRoom(roomSlug || 'general');
    const q = String(opts.q || '').trim().slice(0, 40);
    const limit = Math.min(this.ROSTER_LIMIT, Math.max(1, Number(opts.limit) || this.ROSTER_PAGE));
    const offset = Math.max(0, Number(opts.offset) || 0);
    const cacheKey = `${room.slug}|${q}|${limit}|${offset}`;
    const cached = this.rosterCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.data;

    const activeSince = new Date(Date.now() - this.ACTIVE_WINDOW_MINUTES * 60 * 1000);
    const liveSince = new Date(Date.now() - this.LIVE_WINDOW_SECONDS * 1000);
    const visible = await this.onlineVisibilitySql('u');
    const liveSql = (await this.hasPresenceTable())
      ? `UNION ALL
         SELECT user_id, last_seen AS seen_at, (room_slug = $3) AS in_room
         FROM chat_presence
         WHERE last_seen >= $2`
      : `UNION ALL
         SELECT NULL::int, NOW(), FALSE
         WHERE FALSE AND $2::timestamptz IS NOT NULL AND $3::varchar IS NOT NULL`;
    const searchSql = q
      ? `AND (u.username ILIKE $6 OR COALESCE(u.display_name, '') ILIKE $6)`
      : '';
    const params: unknown[] = [activeSince, liveSince, room.slug, limit + 1, offset];
    if (q) params.push(`%${q.replace(/[%_]/g, '')}%`);

    const rows: Array<{
      id: number;
      username: string;
      displayName: string | null;
      role: string;
      avatar: string | null;
      countryCode: string | null;
      flagEmoji: string | null;
      inRoom: boolean;
      lastSeen: Date | string | null;
    }> = await this.dataSource.query(
      `
      WITH signals AS (
        SELECT user_id, created_at AS seen_at, FALSE AS in_room
        FROM visitor_sessions
        WHERE user_id IS NOT NULL AND created_at >= $1
        UNION ALL
        SELECT user_id, created_at, FALSE
        FROM analytics_events
        WHERE event_type = 'heartbeat' AND user_id IS NOT NULL AND created_at >= $1
        UNION ALL
        SELECT user_id, created_at, FALSE
        FROM chat_messages
        WHERE is_deleted = FALSE AND user_id IS NOT NULL AND created_at >= $1
        ${liveSql}
      ),
      ranked AS (
        SELECT user_id,
               BOOL_OR(in_room) AS in_room,
               MAX(seen_at) AS last_seen
        FROM signals
        GROUP BY user_id
      )
      SELECT
        u.id,
        u.username,
        u.display_name AS "displayName",
        u.role,
        u.avatar,
        u.country_code AS "countryCode",
        u.flag_emoji AS "flagEmoji",
        r.in_room AS "inRoom",
        r.last_seen AS "lastSeen"
      FROM ranked r
      JOIN users u ON u.id = r.user_id
      WHERE u.status = 'active' ${visible} ${searchSql}
      ORDER BY
        r.in_room DESC,
        CASE u.role WHEN 'admin' THEN 0 WHEN 'tipster' THEN 1 ELSE 2 END,
        LOWER(COALESCE(NULLIF(u.display_name, ''), u.username)) ASC
      LIMIT $4 OFFSET $5
      `,
      params,
    );

    const truncated = rows.length > limit;
    const users = rows.slice(0, limit).map((row) => ({
      id: Number(row.id),
      username: row.username,
      displayName: (row.displayName || row.username).trim() || row.username,
      role: row.role,
      avatar: row.avatar ?? null,
      countryCode: row.countryCode ?? null,
      flagEmoji: row.flagEmoji ?? null,
      inRoom: Boolean(row.inRoom),
      lastSeen: row.lastSeen ? new Date(row.lastSeen).toISOString() : null,
    }));

    const [{ total, inRoom }] = await this.dataSource.query(
      `
      WITH signals AS (
        SELECT user_id, FALSE AS in_room FROM visitor_sessions
        WHERE user_id IS NOT NULL AND created_at >= $1
        UNION ALL
        SELECT user_id, FALSE FROM analytics_events
        WHERE event_type = 'heartbeat' AND user_id IS NOT NULL AND created_at >= $1
        UNION ALL
        SELECT user_id, FALSE FROM chat_messages
        WHERE is_deleted = FALSE AND user_id IS NOT NULL AND created_at >= $1
        ${(await this.hasPresenceTable())
          ? `UNION ALL
        SELECT user_id, (room_slug = $3) AS in_room
        FROM chat_presence
        WHERE last_seen >= $2`
          : `UNION ALL
        SELECT NULL::int, FALSE
        WHERE FALSE AND $2::timestamptz IS NOT NULL AND $3::varchar IS NOT NULL`}
      ),
      ranked AS (
        SELECT user_id, BOOL_OR(in_room) AS in_room
        FROM signals
        GROUP BY user_id
      )
      SELECT COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE r.in_room)::int AS "inRoom"
      FROM ranked r
      JOIN users u ON u.id = r.user_id
      WHERE u.status = 'active' ${visible} ${q ? `AND (u.username ILIKE $4 OR COALESCE(u.display_name, '') ILIKE $4)` : ''}
      `,
      q
        ? [activeSince, liveSince, room.slug, `%${q.replace(/[%_]/g, '')}%`]
        : [activeSince, liveSince, room.slug],
    );

    const data: PresenceRoster = {
      room: room.slug,
      totalOnline: Number(total ?? users.length),
      inRoom: Number(inRoom ?? users.filter((u) => u.inRoom).length),
      truncated: truncated || offset + users.length < Number(total ?? users.length),
      offset,
      users,
    };

    this.rosterCache.set(cacheKey, { data, expiresAt: Date.now() + 4_000 });
    return data;
  }

  async touchPresence(userId: number, roomSlug: string): Promise<{ ok: true }> {
    const room = await this.getPublicRoom(roomSlug);
    if (!(await this.hasPresenceTable())) return { ok: true };
    await this.dataSource.query(
      `
      INSERT INTO chat_presence (user_id, room_slug, last_seen)
      VALUES ($1, $2, NOW())
      ON CONFLICT (user_id) DO UPDATE
        SET room_slug = EXCLUDED.room_slug, last_seen = NOW()
      `,
      [userId, room.slug],
    );
    this.rosterCache.clear();
    this.presenceCache = null;
    this.live.publishRoom(room.slug, { type: 'presence', data: { room: room.slug } });
    return { ok: true };
  }

  async leavePresence(userId: number): Promise<{ ok: true }> {
    if (!(await this.hasPresenceTable())) return { ok: true };
    const [row] = await this.dataSource.query(
      `DELETE FROM chat_presence WHERE user_id = $1 RETURNING room_slug AS "roomSlug"`,
      [userId],
    );
    this.rosterCache.clear();
    this.presenceCache = null;
    if (row?.roomSlug) this.live.publishRoom(row.roomSlug, { type: 'presence', data: { room: row.roomSlug } });
    return { ok: true };
  }

  async getOnlineVisibility(userId: number): Promise<{ showOnline: boolean }> {
    if (!(await this.hasOnlineColumn())) return { showOnline: true };
    const [row] = await this.dataSource.query(
      `SELECT show_online_status AS "showOnline" FROM users WHERE id = $1`,
      [userId],
    );
    return { showOnline: row?.showOnline !== false };
  }

  async setOnlineVisibility(userId: number, showOnline: boolean): Promise<{ showOnline: boolean }> {
    if (!(await this.hasOnlineColumn())) return { showOnline: true };
    await this.dataSource.query(
      `UPDATE users SET show_online_status = $2 WHERE id = $1`,
      [userId, showOnline],
    );
    this.rosterCache.clear();
    this.presenceCache = null;
    this.live.publishAllRooms({ type: 'presence', data: { userId } });
    return { showOnline };
  }

  async getPersonCard(username: string, viewerId?: number | null, roomSlug?: string) {
    const clean = String(username || '').trim().replace(/^@/, '');
    if (!clean) throw new BadRequestException('Choose a member.');
    const [row] = await this.dataSource.query(
      `
      SELECT u.id, u.username,
             COALESCE(NULLIF(u.display_name, ''), u.username) AS "displayName",
             u.role, u.avatar, u.bio,
             u.country_code AS "countryCode",
             u.flag_emoji AS "flagEmoji"
             ${ (await this.hasOnlineColumn()) ? `, u.show_online_status AS "showOnline"` : '' }
      FROM users u
      WHERE u.status = 'active' AND LOWER(u.username) = LOWER($1)
      `,
      [clean],
    );
    if (!row) throw new NotFoundException('That member was not found.');
    const hidden = row.showOnline === false;
    let lastSeen: string | null = null;
    let inRoom = false;
    let online = false;
    if (!hidden || viewerId === Number(row.id)) {
      const liveSince = new Date(Date.now() - this.LIVE_WINDOW_SECONDS * 1000);
      const activeSince = new Date(Date.now() - this.ACTIVE_WINDOW_MINUTES * 60 * 1000);
      if (await this.hasPresenceTable()) {
        const [presence] = await this.dataSource.query(
          `SELECT room_slug AS "roomSlug", last_seen AS "lastSeen" FROM chat_presence WHERE user_id = $1`,
          [row.id],
        );
        if (presence?.lastSeen && new Date(presence.lastSeen) >= liveSince) {
          online = true;
          inRoom = !roomSlug || presence.roomSlug === roomSlug;
          lastSeen = new Date(presence.lastSeen).toISOString();
        }
      }
      if (!online) {
        const [activity] = await this.dataSource.query(
          `
          SELECT MAX(seen_at) AS "lastSeen" FROM (
            SELECT created_at AS seen_at FROM visitor_sessions WHERE user_id = $1 AND created_at >= $2
            UNION ALL
            SELECT created_at FROM analytics_events
            WHERE user_id = $1 AND event_type = 'heartbeat' AND created_at >= $2
            UNION ALL
            SELECT created_at FROM chat_messages
            WHERE user_id = $1 AND is_deleted = FALSE AND created_at >= $2
          ) s
          `,
          [row.id, activeSince],
        );
        if (activity?.lastSeen) {
          online = true;
          lastSeen = new Date(activity.lastSeen).toISOString();
        }
      }
    }
    let isFollowing = false;
    if (viewerId && row.role === 'tipster') {
      const [follow] = await this.dataSource.query(
        `SELECT 1 FROM tipster_follows WHERE user_id = $1 AND tipster_id = $2 LIMIT 1`,
        [viewerId, row.id],
      ).catch(() => []);
      isFollowing = Boolean(follow);
    }
    return {
      id: Number(row.id),
      username: row.username,
      displayName: row.displayName,
      role: row.role,
      avatar: row.avatar ?? null,
      bio: row.bio ? String(row.bio).slice(0, 280) : null,
      countryCode: row.countryCode ?? null,
      flagEmoji: row.flagEmoji ?? null,
      online: hidden && viewerId !== Number(row.id) ? false : online,
      inRoom,
      lastSeen: hidden && viewerId !== Number(row.id) ? null : lastSeen,
      isFollowing,
    };
  }

  async markRoomRead(userId: number, roomSlug: string, messageId: number): Promise<{ lastRead: number }> {
    const room = await this.getPublicRoom(roomSlug);
    if (!(await this.hasRoomReads())) return { lastRead: messageId };
    const lastRead = Math.max(0, Number(messageId) || 0);
    await this.dataSource.query(
      `
      INSERT INTO chat_room_reads (room_id, user_id, last_read_message_id, updated_at)
      VALUES ($1, $2, $3, NOW())
      ON CONFLICT (room_id, user_id) DO UPDATE
        SET last_read_message_id = GREATEST(chat_room_reads.last_read_message_id, EXCLUDED.last_read_message_id),
            updated_at = NOW()
      `,
      [room.id, userId, lastRead],
    );
    return { lastRead };
  }

  async getRoomRead(userId: number, roomSlug: string): Promise<{ lastRead: number }> {
    const room = await this.getPublicRoom(roomSlug);
    if (!(await this.hasRoomReads())) return { lastRead: 0 };
    const [row] = await this.dataSource.query(
      `SELECT last_read_message_id AS "lastRead" FROM chat_room_reads WHERE room_id = $1 AND user_id = $2`,
      [room.id, userId],
    );
    return { lastRead: Number(row?.lastRead ?? 0) };
  }

  async assertCanChat(userId: number): Promise<void> {
    await this.assertNotBanned(userId);
  }

  async typingIdentity(userId: number): Promise<{ username: string; displayName: string }> {
    const [row] = await this.dataSource.query(
      `SELECT username, COALESCE(NULLIF(display_name, ''), username) AS "displayName" FROM users WHERE id = $1`,
      [userId],
    );
    if (!row) throw new NotFoundException('That member was not found.');
    return { username: row.username, displayName: row.displayName };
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
      .addSelect(['u.id', 'u.username', 'u.displayName', 'u.role', 'u.avatar', 'u.countryCode', 'u.flagEmoji'])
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
          displayName: m.user?.displayName || m.user?.username,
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
      .addSelect(['u.id', 'u.username', 'u.displayName', 'u.role', 'u.avatar', 'u.countryCode', 'u.flagEmoji'])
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
        id: m.user?.id, username: m.user?.username, displayName: m.user?.displayName || m.user?.username,
        role: m.user?.role, avatar: m.user?.avatar,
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
      `SELECT id, username, display_name as "displayName", role, avatar, country_code as "countryCode", flag_emoji as "flagEmoji" FROM users WHERE id = $1`, [userId],
    );

    void this.notifyChatMentions(userId, userRow?.username || 'Someone', room.slug, room.name, saved.content).catch(() => {});
    void this.live.clearTyping(room.slug, userId);
    this.live.publishRoom(room.slug, { type: 'message', data: { id: saved.id, room: room.slug } });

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

  private async hasPresenceTable(): Promise<boolean> {
    if (this.presenceTableReady === true) return true;
    try {
      await this.dataSource.query(`SELECT 1 FROM chat_presence LIMIT 1`);
      this.presenceTableReady = true;
      return true;
    } catch {
      this.presenceTableReady = false;
      return false;
    }
  }

  private async hasOnlineColumn(): Promise<boolean> {
    if (this.onlineColumnReady === true) return true;
    try {
      await this.dataSource.query(`SELECT show_online_status FROM users LIMIT 1`);
      this.onlineColumnReady = true;
      return true;
    } catch {
      this.onlineColumnReady = false;
      return false;
    }
  }

  private async hasRoomReads(): Promise<boolean> {
    if (this.roomReadsReady === true) return true;
    try {
      await this.dataSource.query(`SELECT 1 FROM chat_room_reads LIMIT 1`);
      this.roomReadsReady = true;
      return true;
    } catch {
      this.roomReadsReady = false;
      return false;
    }
  }

  private async onlineVisibilitySql(alias: string): Promise<string> {
    if (!(await this.hasOnlineColumn())) return '';
    return `AND COALESCE(${alias}.show_online_status, TRUE) = TRUE`;
  }

  private async presenceUnionSql(sinceParam: string): Promise<string> {
    if (!(await this.hasPresenceTable())) return '';
    return `UNION SELECT DISTINCT user_id FROM chat_presence WHERE last_seen >= ${sinceParam}`;
  }

  private async notifyChatMentions(
    actorId: number,
    actorName: string,
    roomSlug: string,
    roomName: string,
    content: string,
  ): Promise<void> {
    const names = extractChatMentionUsernames(content);
    if (names.length === 0) return;
    const rows: Array<{ id: number; username: string }> = await this.dataSource.query(
      `SELECT id, username FROM users
       WHERE status = 'active' AND LOWER(username) = ANY($1)`,
      [names.map((n) => n.toLowerCase())],
    );
    const preview = content.trim().slice(0, 140);
    for (const user of rows) {
      if (user.id === actorId) continue;
      await this.notificationsService.create({
        userId: user.id,
        type: 'chat_mention',
        title: 'You were mentioned in Community',
        message: `${actorName} mentioned you in ${roomName}: "${preview}"`,
        link: `/community?room=${encodeURIComponent(roomSlug)}`,
        icon: 'comment',
        metadata: { actorName, room: roomName, roomSlug },
      });
    }
  }

  private async publicRoomIds(): Promise<number[]> {
    const rooms = await this.roomRepo.find({ where: { isActive: true } });
    return rooms.filter((r) => isChatRoomPublic(r.slug)).map((r) => r.id);
  }

  private async withRoomActivity(rooms: ChatRoom[]): Promise<any[]> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const activeSince = new Date(Date.now() - this.ACTIVE_WINDOW_MINUTES * 60 * 1000);

    const liveSince = new Date(Date.now() - this.LIVE_WINDOW_SECONDS * 1000);
    const presenceReady = await this.hasPresenceTable();
    const [todayCounts, activePerRoom] = await Promise.all([
      this.dataSource.query(`
        SELECT room_id, COUNT(*) as count
        FROM chat_messages
        WHERE is_deleted = FALSE AND created_at >= $1
        GROUP BY room_id
      `, [today]),
      presenceReady
        ? this.dataSource.query(`
            SELECT r.id AS room_id, COUNT(DISTINCT p.user_id) AS count
            FROM chat_presence p
            JOIN chat_rooms r ON r.slug = p.room_slug
            JOIN users u ON u.id = p.user_id
            WHERE p.last_seen >= $1 AND u.status = 'active'
            GROUP BY r.id
          `, [liveSince])
        : this.dataSource.query(`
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
