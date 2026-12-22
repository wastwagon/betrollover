import type { SportType } from '../../config/sports.config';

export interface NormalizedInjury {
  playerId: number;
  playerName: string;
  teamId: number;
  teamName: string;
  type: string;
  reason: string;
  imageUrl: string | null;
  fixtureApiId: number;
  leagueName: string;
  publishedAt: Date;
}

export interface InjuryArticleContext {
  opponentName?: string | null;
  isHome?: boolean | null;
  teammatesOut?: string[];
}

function readName(value: unknown): string {
  if (!value || typeof value !== 'object') return '';
  const o = value as Record<string, unknown>;
  if (typeof o.name === 'string') return o.name;
  if (typeof o.firstname === 'string' || typeof o.lastname === 'string') {
    return `${o.firstname ?? ''} ${o.lastname ?? ''}`.trim();
  }
  return '';
}

function readId(value: unknown): number {
  if (!value || typeof value !== 'object') return 0;
  const id = (value as Record<string, unknown>).id;
  return typeof id === 'number' ? id : Number(id) || 0;
}

function readUrl(value: unknown, key: string): string | null {
  if (!value || typeof value !== 'object') return null;
  const raw = (value as Record<string, unknown>)[key];
  if (typeof raw !== 'string') return null;
  const url = raw.trim();
  return /^https:\/\//i.test(url) && url.length <= 500 ? url : null;
}

function readDate(value: unknown): Date {
  if (!value || typeof value !== 'object') return new Date();
  const o = value as Record<string, unknown>;
  const raw = o.date ?? o.timestamp;
  if (typeof raw === 'string' || typeof raw === 'number') {
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date();
}

/** Map API-Sports injury rows (football + american football) into news article fields. */
export function normalizeInjuryRow(
  row: Record<string, unknown>,
  _sport: SportType,
): NormalizedInjury | null {
  const player = row.player as Record<string, unknown> | undefined;
  const team = row.team as Record<string, unknown> | undefined;
  const fixture = (row.fixture ?? row.game) as Record<string, unknown> | undefined;
  const league = row.league as Record<string, unknown> | undefined;

  const playerName = readName(player);
  const teamName = readName(team);
  if (!playerName || !teamName) return null;

  const playerId = readId(player);
  const teamId = readId(team);
  const type =
    (typeof player?.type === 'string' && player.type) ||
    (typeof row.type === 'string' && row.type) ||
    'Missing Fixture';
  const reason =
    (typeof player?.reason === 'string' && player.reason) ||
    (typeof row.reason === 'string' && row.reason) ||
    'an undisclosed issue';

  return {
    playerId,
    playerName,
    teamId,
    teamName,
    type,
    reason,
    imageUrl: readUrl(player, 'photo') ?? readUrl(team, 'logo'),
    fixtureApiId: readId(fixture),
    leagueName: readName(league),
    publishedAt: readDate(fixture),
  };
}

export function injuryArticleSlug(
  sport: SportType,
  playerId: number,
  teamId: number,
  dateStr: string,
): string {
  const base = `injury-${playerId}-${teamId}-${dateStr}`;
  return sport === 'football' ? base : `${sport}-${base}`;
}

/** Single-paragraph body written by the original injury template. */
export function isLegacyInjuryContent(content: string | null | undefined): boolean {
  return !!content && content.startsWith('Team news update:') && !content.includes('\n\n');
}

function formatList(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function injuryArticleCopy(
  injury: NormalizedInjury,
  dateStr: string,
  ctx: InjuryArticleContext = {},
): {
  title: string;
  excerpt: string;
  content: string;
} {
  const title = `${injury.playerName} sidelined for ${injury.teamName}`;
  const excerpt = `${injury.playerName} is listed as ${injury.type.toLowerCase()} due to ${injury.reason.toLowerCase()}.`;

  const opponent = ctx.opponentName?.trim();
  const match = opponent
    ? `${injury.teamName}'s ${ctx.isHome === false ? 'trip to' : 'game against'} ${opponent}`
    : `${injury.teamName}'s upcoming game`;
  const competition = injury.leagueName ? ` (${injury.leagueName})` : '';

  const paragraphs = [
    `Team news update: ${injury.playerName} will be unavailable for ${match}${competition} on ${dateStr}.`,
    `The player is currently classified as "${injury.type}" due to ${injury.reason.toLowerCase()}.`,
  ];

  const others = (ctx.teammatesOut ?? []).filter((n) => n && n !== injury.playerName);
  if (others.length > 0) {
    const shown = others.slice(0, 8);
    const extra = others.length - shown.length;
    paragraphs.push(
      `${injury.teamName} are also without ${formatList(shown)}${extra > 0 ? ` and ${extra} other player${extra === 1 ? '' : 's'}` : ''} for this fixture.`,
    );
  }

  paragraphs.push(
    'Absences like this can shift team strength and market prices, so check the latest team news before placing or following a pick on this match.',
  );

  return { title, excerpt, content: paragraphs.join('\n\n') };
}
