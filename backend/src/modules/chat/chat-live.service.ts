import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createClient, type RedisClientType } from 'redis';

export type ChatLiveEvent = {
  type: 'message' | 'presence' | 'typing' | 'read' | 'dm';
  data: Record<string, unknown>;
};

type Listener = (event: ChatLiveEvent) => void;

type TypingRow = {
  userId: number;
  username: string;
  displayName: string;
  room: string;
  expiresAt: number;
};

type LiveEnvelope = {
  origin: string;
  scope: 'room' | 'user' | 'all';
  room?: string;
  userId?: number;
  event: ChatLiveEvent;
};

const TYPING_TTL_MS = 4_000;
const LIVE_CHANNEL = 'chat:live';

/**
 * Fan-out for community rooms and private threads.
 * Redis shares events and typing across API instances. Memory is the fallback.
 */
@Injectable()
export class ChatLiveService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ChatLiveService.name);
  private readonly origin = `${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  private roomListeners = new Map<string, Set<Listener>>();
  private userListeners = new Map<number, Set<Listener>>();
  private typing = new Map<string, TypingRow>();
  private publisher: RedisClientType | null = null;
  private subscriber: RedisClientType | null = null;

  async onModuleInit(): Promise<void> {
    const url = process.env.REDIS_URL?.trim();
    if (!url) return;
    try {
      const redisOptions = {
        url,
        socket: {
          connectTimeout: 2500,
          reconnectStrategy: (retries: number) => (retries > 8 ? new Error('Redis reconnect stopped') : Math.min(retries * 100, 1000)),
        },
      };
      this.publisher = createClient(redisOptions);
      this.subscriber = this.publisher.duplicate();
      this.publisher.on('error', (err) => this.logger.warn(`Chat live Redis publisher: ${err.message}`));
      this.subscriber.on('error', (err) => this.logger.warn(`Chat live Redis subscriber: ${err.message}`));
      await this.withTimeout(this.publisher.connect(), 4000, 'Redis publisher connect timed out');
      await this.withTimeout(this.subscriber.connect(), 4000, 'Redis subscriber connect timed out');
      await this.subscriber.subscribe(LIVE_CHANNEL, (raw) => this.onRedisMessage(raw));
      this.logger.log('Chat live events are shared through Redis');
    } catch (err: any) {
      this.logger.warn(`Chat live Redis unavailable, using this process only: ${err?.message || err}`);
      await this.closeRedis();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.closeRedis();
  }

  subscribeRoom(room: string, listener: Listener): () => void {
    const set = this.roomListeners.get(room) ?? new Set<Listener>();
    set.add(listener);
    this.roomListeners.set(room, set);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.roomListeners.delete(room);
    };
  }

  subscribeUser(userId: number, listener: Listener): () => void {
    const set = this.userListeners.get(userId) ?? new Set<Listener>();
    set.add(listener);
    this.userListeners.set(userId, set);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.userListeners.delete(userId);
    };
  }

  publishRoom(room: string, event: ChatLiveEvent): void {
    this.deliverRoom(room, event);
    this.publishRedis({ origin: this.origin, scope: 'room', room, event });
  }

  publishAllRooms(event: ChatLiveEvent): void {
    for (const room of this.roomListeners.keys()) this.deliverRoom(room, event);
    this.publishRedis({ origin: this.origin, scope: 'all', event });
  }

  publishUser(userId: number, event: ChatLiveEvent): void {
    this.deliverUser(userId, event);
    this.publishRedis({ origin: this.origin, scope: 'user', userId, event });
  }

  async markTyping(row: Omit<TypingRow, 'expiresAt'>): Promise<TypingRow> {
    const next = { ...row, expiresAt: Date.now() + TYPING_TTL_MS };
    this.typing.set(`${row.room}:${row.userId}`, next);
    if (this.publisher?.isOpen) {
      const key = this.typingKey(row.room, row.userId);
      await this.publisher.set(key, JSON.stringify(next), { PX: TYPING_TTL_MS });
      await this.publisher.sAdd(this.typingRoomKey(row.room), String(row.userId));
      await this.publisher.pExpire(this.typingRoomKey(row.room), TYPING_TTL_MS * 2);
    }
    this.publishRoom(row.room, {
      type: 'typing',
      data: { username: row.username, displayName: row.displayName, userId: row.userId },
    });
    return next;
  }

  async clearTyping(room: string, userId: number): Promise<void> {
    this.typing.delete(`${room}:${userId}`);
    if (!this.publisher?.isOpen) return;
    await this.publisher.del(this.typingKey(room, userId));
    await this.publisher.sRem(this.typingRoomKey(room), String(userId));
  }

  async listTyping(room: string, exceptUserId?: number): Promise<Array<Omit<TypingRow, 'expiresAt' | 'room'>>> {
    if (this.publisher?.isOpen) {
      const ids = await this.publisher.sMembers(this.typingRoomKey(room));
      const rows: Array<Omit<TypingRow, 'expiresAt' | 'room'>> = [];
      for (const id of ids) {
        const userId = Number(id);
        if (exceptUserId != null && userId === exceptUserId) continue;
        const raw = await this.publisher.get(this.typingKey(room, userId));
        if (!raw) {
          await this.publisher.sRem(this.typingRoomKey(room), id);
          continue;
        }
        const parsed = JSON.parse(raw) as TypingRow;
        rows.push({ userId: parsed.userId, username: parsed.username, displayName: parsed.displayName });
      }
      return rows;
    }

    const now = Date.now();
    const rows: Array<Omit<TypingRow, 'expiresAt' | 'room'>> = [];
    for (const [key, row] of this.typing) {
      if (row.expiresAt <= now) {
        this.typing.delete(key);
        continue;
      }
      if (row.room !== room) continue;
      if (exceptUserId != null && row.userId === exceptUserId) continue;
      rows.push({ userId: row.userId, username: row.username, displayName: row.displayName });
    }
    return rows;
  }

  private deliverRoom(room: string, event: ChatLiveEvent): void {
    const set = this.roomListeners.get(room);
    if (!set) return;
    for (const listener of set) listener(event);
  }

  private deliverUser(userId: number, event: ChatLiveEvent): void {
    const set = this.userListeners.get(userId);
    if (!set) return;
    for (const listener of set) listener(event);
  }

  private publishRedis(envelope: LiveEnvelope): void {
    if (!this.publisher?.isOpen) return;
    void this.publisher.publish(LIVE_CHANNEL, JSON.stringify(envelope)).catch((err) => {
      this.logger.warn(`Chat live publish failed: ${err?.message || err}`);
    });
  }

  private onRedisMessage(raw: string): void {
    try {
      const envelope = JSON.parse(raw) as LiveEnvelope;
      if (!envelope?.event || envelope.origin === this.origin) return;
      if (envelope.scope === 'room' && envelope.room) this.deliverRoom(envelope.room, envelope.event);
      else if (envelope.scope === 'user' && envelope.userId) this.deliverUser(envelope.userId, envelope.event);
      else if (envelope.scope === 'all') {
        for (const room of this.roomListeners.keys()) this.deliverRoom(room, envelope.event);
      }
    } catch {
      /* ignore a malformed live frame */
    }
  }

  private typingKey(room: string, userId: number): string {
    return `chat:typing:${room}:${userId}`;
  }

  private typingRoomKey(room: string): string {
    return `chat:typing-room:${room}`;
  }

  private async withTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        work,
        new Promise<T>((_, reject) => {
          timer = setTimeout(() => reject(new Error(message)), ms);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async closeRedis(): Promise<void> {
    const clients = [this.subscriber, this.publisher];
    this.subscriber = null;
    this.publisher = null;
    for (const client of clients) {
      if (!client) continue;
      try {
        if (client.isOpen) await client.quit();
        else await client.disconnect();
      } catch {
        /* already closed */
      }
    }
  }
}
