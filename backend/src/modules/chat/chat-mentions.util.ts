/** Extract @username tokens from a chat message (max 5 unique, case-insensitive). */
const MENTION_PATTERN = /(^|[^a-zA-Z0-9_])@([a-zA-Z0-9_]{2,30})\b/g;

export function extractChatMentionUsernames(body: string, max = 5): string[] {
  const seen = new Set<string>();
  const usernames: string[] = [];
  for (const match of String(body ?? '').matchAll(MENTION_PATTERN)) {
    const raw = match[2];
    if (!raw) continue;
    const key = raw.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    usernames.push(raw);
    if (usernames.length >= max) break;
  }
  return usernames;
}
