import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { filterMessageContent } from './chat-filter.util';
import { ChatLiveService } from './chat-live.service';
import { ChatService } from './chat.service';
import { NotificationsService } from '../notifications/notifications.service';

type Person = {
  id: number;
  username: string;
  displayName: string;
  role: string;
  avatar: string | null;
};

@Injectable()
export class ChatDmService {
  constructor(
    private dataSource: DataSource,
    private chatService: ChatService,
    private live: ChatLiveService,
    private notifications: NotificationsService,
  ) {}

  async listThreads(userId: number) {
    if (!(await this.ready())) return { threads: [], unread: 0 };
    const rows = await this.dataSource.query(
      `
      SELECT
        t.id,
        t.updated_at AS "updatedAt",
        CASE WHEN t.user_low = $1 THEN t.user_high ELSE t.user_low END AS "peerId",
        u.username,
        COALESCE(NULLIF(u.display_name, ''), u.username) AS "displayName",
        u.role,
        u.avatar,
        m.content AS "lastContent",
        m.created_at AS "lastAt",
        m.sender_id AS "lastSenderId",
        COALESCE(r.last_read_message_id, 0) AS "lastReadId",
        (
          SELECT COUNT(*)::int
          FROM chat_dm_messages unread
          WHERE unread.thread_id = t.id
            AND unread.is_deleted = FALSE
            AND unread.sender_id <> $1
            AND unread.id > COALESCE(r.last_read_message_id, 0)
        ) AS unread
      FROM chat_dm_threads t
      JOIN users u ON u.id = CASE WHEN t.user_low = $1 THEN t.user_high ELSE t.user_low END
      LEFT JOIN LATERAL (
        SELECT content, created_at, sender_id, id
        FROM chat_dm_messages
        WHERE thread_id = t.id AND is_deleted = FALSE
        ORDER BY id DESC
        LIMIT 1
      ) m ON TRUE
      LEFT JOIN chat_dm_reads r ON r.thread_id = t.id AND r.user_id = $1
      WHERE t.user_low = $1 OR t.user_high = $1
      ORDER BY t.updated_at DESC
      LIMIT 40
      `,
      [userId],
    );
    const threads = rows.map((row: any) => ({
      id: Number(row.id),
      peer: {
        id: Number(row.peerId),
        username: row.username,
        displayName: row.displayName,
        role: row.role,
        avatar: row.avatar ?? null,
      },
      lastContent: row.lastContent ?? '',
      lastAt: row.lastAt ?? row.updatedAt,
      lastSenderId: row.lastSenderId ? Number(row.lastSenderId) : null,
      unread: Number(row.unread ?? 0),
    }));
    return {
      threads,
      unread: threads.reduce((sum: number, thread: { unread: number }) => sum + thread.unread, 0),
    };
  }

  async openThread(userId: number, username: string) {
    await this.chatService.assertCanChat(userId);
    const peer = await this.findActiveUser(username);
    if (peer.id === userId) throw new BadRequestException('You cannot message yourself.');
    if (!(await this.ready())) throw new BadRequestException('Messages are not available yet.');
    const low = Math.min(userId, peer.id);
    const high = Math.max(userId, peer.id);
    const [existing] = await this.dataSource.query(
      `SELECT id FROM chat_dm_threads WHERE user_low = $1 AND user_high = $2`,
      [low, high],
    );
    if (existing) return this.getThread(userId, Number(existing.id));
    const [created] = await this.dataSource.query(
      `INSERT INTO chat_dm_threads (user_low, user_high) VALUES ($1, $2) RETURNING id`,
      [low, high],
    );
    return this.getThread(userId, Number(created.id));
  }

  async getThread(userId: number, threadId: number) {
    const thread = await this.requireMember(userId, threadId);
    const messages = await this.listMessages(userId, threadId);
    return { ...thread, messages };
  }

  async listMessages(userId: number, threadId: number) {
    const thread = await this.requireMember(userId, threadId);
    const rows = await this.dataSource.query(
      `
      SELECT m.id, m.sender_id AS "senderId", m.content, m.created_at AS "createdAt"
      FROM chat_dm_messages m
      WHERE m.thread_id = $1 AND m.is_deleted = FALSE
      ORDER BY m.id DESC
      LIMIT 80
      `,
      [threadId],
    );
    const [peerRead] = await this.dataSource.query(
      `SELECT last_read_message_id AS "lastReadId" FROM chat_dm_reads WHERE thread_id = $1 AND user_id = $2`,
      [threadId, thread.peer.id],
    );
    return {
      threadId,
      peer: thread.peer,
      peerLastReadId: Number(peerRead?.lastReadId ?? 0),
      messages: rows.reverse().map((row: any) => ({
        id: Number(row.id),
        senderId: Number(row.senderId),
        content: row.content,
        createdAt: row.createdAt,
        mine: Number(row.senderId) === userId,
        seen: Number(row.senderId) === userId && Number(row.id) <= Number(peerRead?.lastReadId ?? 0),
      })),
    };
  }

  async send(userId: number, threadId: number, content: string) {
    await this.chatService.assertCanChat(userId);
    const thread = await this.requireMember(userId, threadId);
    const text = String(content || '').trim();
    if (!text) throw new BadRequestException('Write a message first.');
    if (text.length > 500) throw new BadRequestException('Messages can be up to 500 characters.');
    const check = filterMessageContent(text);
    if (check.blocked) {
      throw new BadRequestException(check.reason || 'Your message was blocked.');
    }
    const recent = await this.dataSource.query(
      `SELECT COUNT(*)::int AS c FROM chat_dm_messages
       WHERE sender_id = $1 AND created_at > NOW() - INTERVAL '10 seconds'`,
      [userId],
    );
    if (Number(recent[0]?.c ?? 0) >= 8) {
      throw new ForbiddenException('You are sending messages too quickly. Please wait a moment.');
    }
    const [saved] = await this.dataSource.query(
      `INSERT INTO chat_dm_messages (thread_id, sender_id, content)
       VALUES ($1, $2, $3)
       RETURNING id, created_at AS "createdAt"`,
      [threadId, userId, text],
    );
    await this.dataSource.query(`UPDATE chat_dm_threads SET updated_at = NOW() WHERE id = $1`, [threadId]);
    await this.markRead(userId, threadId, Number(saved.id));

    const [actor] = await this.dataSource.query(
      `SELECT COALESCE(NULLIF(display_name, ''), username) AS name, username FROM users WHERE id = $1`,
      [userId],
    );
    const actorName = actor?.name || actor?.username || 'Someone';
    void this.notifications.create({
      userId: thread.peer.id,
      type: 'chat_dm',
      title: 'New private message',
      message: `${actorName}: ${text.slice(0, 140)}`,
      link: `/community?dm=${threadId}`,
      icon: 'comment',
      metadata: { actorName, threadId: String(threadId) },
    }).catch(() => {});

    const payload = {
      threadId,
      id: Number(saved.id),
      senderId: userId,
      content: text,
      createdAt: saved.createdAt,
    };
    this.live.publishUser(thread.peer.id, { type: 'dm', data: payload });
    this.live.publishUser(userId, { type: 'dm', data: payload });
    return { ...payload, mine: true, seen: false };
  }

  async markRead(userId: number, threadId: number, messageId?: number) {
    await this.requireMember(userId, threadId);
    const [latest] = messageId
      ? [{ id: messageId }]
      : await this.dataSource.query(
          `SELECT COALESCE(MAX(id), 0)::int AS id FROM chat_dm_messages WHERE thread_id = $1 AND is_deleted = FALSE`,
          [threadId],
        );
    const lastRead = Number(latest?.id ?? 0);
    await this.dataSource.query(
      `
      INSERT INTO chat_dm_reads (thread_id, user_id, last_read_message_id, updated_at)
      VALUES ($1, $2, $3, NOW())
      ON CONFLICT (thread_id, user_id) DO UPDATE
        SET last_read_message_id = GREATEST(chat_dm_reads.last_read_message_id, EXCLUDED.last_read_message_id),
            updated_at = NOW()
      `,
      [threadId, userId, lastRead],
    );
    const thread = await this.requireMember(userId, threadId);
    this.live.publishUser(thread.peer.id, { type: 'read', data: { threadId, userId, lastRead } });
    return { ok: true, lastRead };
  }

  private async requireMember(userId: number, threadId: number) {
    if (!(await this.ready())) throw new NotFoundException('Conversation not found.');
    const [row] = await this.dataSource.query(
      `
      SELECT t.id,
             CASE WHEN t.user_low = $2 THEN t.user_high ELSE t.user_low END AS "peerId"
      FROM chat_dm_threads t
      WHERE t.id = $1 AND (t.user_low = $2 OR t.user_high = $2)
      `,
      [threadId, userId],
    );
    if (!row) throw new NotFoundException('Conversation not found.');
    const peer = await this.loadPerson(Number(row.peerId));
    return { id: Number(row.id), peer };
  }

  private async findActiveUser(username: string): Promise<Person> {
    const clean = String(username || '').trim().replace(/^@/, '');
    if (!clean) throw new BadRequestException('Choose someone to message.');
    const [row] = await this.dataSource.query(
      `SELECT id, username, COALESCE(NULLIF(display_name, ''), username) AS "displayName", role, avatar
       FROM users WHERE status = 'active' AND LOWER(username) = LOWER($1)`,
      [clean],
    );
    if (!row) throw new NotFoundException('That member was not found.');
    return {
      id: Number(row.id),
      username: row.username,
      displayName: row.displayName,
      role: row.role,
      avatar: row.avatar ?? null,
    };
  }

  private async loadPerson(id: number): Promise<Person> {
    const [row] = await this.dataSource.query(
      `SELECT id, username, COALESCE(NULLIF(display_name, ''), username) AS "displayName", role, avatar
       FROM users WHERE id = $1 AND status = 'active'`,
      [id],
    );
    if (!row) throw new NotFoundException('That member was not found.');
    return {
      id: Number(row.id),
      username: row.username,
      displayName: row.displayName,
      role: row.role,
      avatar: row.avatar ?? null,
    };
  }

  private readyCache: boolean | null = null;

  private async ready(): Promise<boolean> {
    if (this.readyCache === true) return true;
    try {
      await this.dataSource.query(`SELECT 1 FROM chat_dm_threads LIMIT 1`);
      this.readyCache = true;
      return true;
    } catch {
      this.readyCache = false;
      return false;
    }
  }
}
