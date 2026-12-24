const MENTION_BEFORE_CURSOR = /@([a-zA-Z0-9_]*)$/;

/** Active @query at the cursor. Empty string means the user just typed @. */
export function getActiveChatMentionQuery(text: string, cursor: number): string | null {
  const before = text.slice(0, cursor);
  const match = before.match(MENTION_BEFORE_CURSOR);
  if (!match) return null;
  return match[1];
}

export function insertChatMentionAtCursor(
  text: string,
  cursor: number,
  username: string,
): { nextText: string; nextCursor: number } {
  const before = text.slice(0, cursor);
  const after = text.slice(cursor);
  const match = before.match(MENTION_BEFORE_CURSOR);
  if (!match) {
    const mention = `@${username} `;
    const prefix = before && !/\s$/.test(before) ? `${before} ` : before;
    return { nextText: prefix + mention + after, nextCursor: prefix.length + mention.length };
  }
  const start = before.length - match[0].length;
  const prefix = text.slice(0, start);
  const mention = `@${username} `;
  return { nextText: prefix + mention + after, nextCursor: prefix.length + mention.length };
}

export function appendChatMention(text: string, username: string): string {
  const mention = `@${username}`;
  const trimmed = text.trimEnd();
  if (!trimmed) return `${mention} `;
  if (trimmed.toLowerCase().includes(mention.toLowerCase())) return `${trimmed} `;
  return `${trimmed} ${mention} `;
}
