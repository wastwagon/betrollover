/**
 * Public-facing pick titles for SEO, list link text and share copy.
 *
 * Multi-match SEO: "[Home1] vs [Away1] + [Home2] vs [Away2], [D Mon YYYY]"
 * Single SEO: "[Home] vs [Away], [D Mon YYYY]"
 *
 * Visible headings use match names only. Publishers may append a machine stamp
 * " · YYYY-MM-DD" (desk day) and/or " · #id". Strip those with
 * stripPickTitleMachineStamp / displayPickTitle.
 *
 * Older stored titles used a "2-match pick:" prefix. Display helpers still
 * recognise and rewrite that form.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const GENERATED_MATCH_PICK_PREFIX = /^\d+-match pick:\s*/i;
const TRAILING_PICK_DATE = /,\s*\d{1,2}\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}\s*$/i;

export function formatPickKickoffDate(date: Date | string | null | undefined): string | null {
  if (!date) return null;
  const d = date instanceof Date ? date : new Date(date);
  if (!Number.isFinite(d.getTime())) return null;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export type PickSeoTitleLeg = {
  homeTeam?: string | null;
  awayTeam?: string | null;
  matchDescription?: string | null;
  prediction?: string | null;
  outcomeKey?: string | null;
  matchDate?: Date | string | null;
};

function parseTeamsFromMatchDescription(desc: string | null | undefined): { home: string; away: string } | null {
  const raw = (desc || '').trim();
  if (!raw) return null;
  const parts = raw.split(/\s+vs\.?\s+/i);
  if (parts.length < 2) return null;
  const home = parts[0]?.trim();
  const away = parts.slice(1).join(' vs ').trim();
  if (!home || !away) return null;
  return { home, away };
}

function teamsFromLeg(leg: PickSeoTitleLeg): { home: string; away: string } | null {
  if (leg.homeTeam?.trim() && leg.awayTeam?.trim()) {
    return { home: leg.homeTeam.trim(), away: leg.awayTeam.trim() };
  }
  return parseTeamsFromMatchDescription(leg.matchDescription);
}

function uniqueMatchPairs(legs: PickSeoTitleLeg[]): { home: string; away: string }[] {
  const list = Array.isArray(legs) ? legs.filter(Boolean) : [];
  const pairs: { home: string; away: string }[] = [];
  const seen = new Set<string>();
  for (const leg of list) {
    const teams = teamsFromLeg(leg);
    if (!teams) continue;
    const key = `${teams.home.toLowerCase()} vs ${teams.away.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.push(teams);
  }
  return pairs;
}

/** Remove desk-day ISO stamp and prediction-id suffix for public display. */
export function stripPickTitleMachineStamp(title: string | null | undefined): string {
  let t = (title || '').trim();
  if (!t) return '';
  t = t.replace(/\s·\s#\d+\s*$/u, '').trim();
  t = t.replace(/\s·\s\d{4}-\d{2}-\d{2}\s*$/u, '').trim();
  return t;
}

/** Drop the old "2-match pick:" prefix from stored titles. */
export function stripGeneratedPickTitlePrefix(title: string | null | undefined): string {
  return (title || '').replace(GENERATED_MATCH_PICK_PREFIX, '').trim();
}

function stripTrailingPickDate(title: string): string {
  return title.replace(TRAILING_PICK_DATE, '').trim();
}

/**
 * Unique "Home vs Away" lines from legs, in fixture order.
 */
export function pickMatchHeadings(legs: PickSeoTitleLeg[]): string[] {
  return uniqueMatchPairs(legs).map((p) => `${p.home} vs ${p.away}`);
}

/**
 * Build public SEO title from legs.
 * Falls back to null when teams are missing so callers can keep an existing title.
 */
export function buildPickSeoTitle(legs: PickSeoTitleLeg[]): string | null {
  const list = Array.isArray(legs) ? legs.filter(Boolean) : [];
  if (list.length === 0) return null;

  const pairs = uniqueMatchPairs(list);
  if (pairs.length === 0) return null;

  const dateStr =
    list.map((l) => formatPickKickoffDate(l.matchDate)).find(Boolean) || null;

  const matchList = pairs.map((p) => `${p.home} vs ${p.away}`).join(' + ');
  return dateStr ? `${matchList}, ${dateStr}` : matchList;
}

/** True for auto-built match-list titles, including the old "2-match pick:" form. */
export function isGeneratedPickTitle(
  title: string | null | undefined,
  legs: PickSeoTitleLeg[] = [],
): boolean {
  const stored = stripGeneratedPickTitlePrefix(stripPickTitleMachineStamp(title));
  if (!stored) return true;
  if (isLegacyGenericPickTitle(title) || isLegacyGenericPickTitle(stored)) return true;
  if (GENERATED_MATCH_PICK_PREFIX.test((title || '').trim())) return true;
  const seo = buildPickSeoTitle(legs);
  if (seo && (stored === seo || stored === stripTrailingPickDate(seo))) return true;
  const heading = pickMatchHeadings(legs).join(' + ');
  if (heading && stored === heading) return true;
  if (TRAILING_PICK_DATE.test(stored) && /\bvs\.?\b/i.test(stored)) return true;
  return false;
}

/**
 * Prefer SEO title from legs; otherwise strip machine stamps from stored title.
 * Replaces legacy desk / generated match-list titles when legs are available.
 */
export function displayPickTitle(
  storedTitle: string | null | undefined,
  legs: PickSeoTitleLeg[],
  fallback = 'Football pick',
): string {
  const seo = buildPickSeoTitle(legs);
  const storedRaw = stripPickTitleMachineStamp(storedTitle);
  const stored = stripGeneratedPickTitlePrefix(storedRaw);
  if (seo && isGeneratedPickTitle(storedTitle, legs)) return seo;
  return stored || seo || fallback;
}

/**
 * Short visible heading: match names, or a tipster's own title.
 * Dates stay in metadata and kickoff lines.
 */
export function displayPickHeading(
  storedTitle: string | null | undefined,
  legs: PickSeoTitleLeg[],
  fallback = 'Football pick',
): string {
  const storedRaw = stripPickTitleMachineStamp(storedTitle);
  const stored = stripTrailingPickDate(stripGeneratedPickTitlePrefix(storedRaw));
  if (stored && !isGeneratedPickTitle(storedTitle, legs) && !isGeneratedPickTitle(stored, legs)) {
    return stored;
  }
  const headings = pickMatchHeadings(legs);
  if (headings.length > 0) return headings.join(' + ');
  return stored || fallback;
}

/** True for legacy AI / Acca Desk titles that should not be shown publicly. */
export function isLegacyGenericPickTitle(title: string | null | undefined): boolean {
  const t = (title || '').trim();
  if (!t) return true;
  if (/^(Single|2-Pick Acca)(\s*\(|$)/i.test(t)) return true;
  if (/^Pick\s*#?\d+$/i.test(t)) return true;
  // Desk / publisher stamps: "… · Early · 2-fold @ 2.37 · 2026-11-10"
  if (/\b2-fold\s*@/i.test(t)) return true;
  if (/·\s*(Early|Afternoon|Evening|Midnight)\s*·/i.test(t)) return true;
  // Old "Safe · Mixed Markets · …" / "Sure · 1X2 · …" risk·market labels
  if (/^(Sure|Safe|Medium|High|Low Odds|Medium Odds|High Odds)\s*·/i.test(t) && /·/.test(t)) {
    return true;
  }
  return false;
}
