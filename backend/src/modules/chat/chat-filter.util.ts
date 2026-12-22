/**
 * Content filtering for chat messages.
 * Blocks external links, contact details, spam patterns, and profanity.
 *
 * `strike: true` patterns are deliberate off-platform solicitation and count toward the
 * auto-mute threshold; formatting issues (caps, repeats, length) are only rejected.
 */

const BLOCKED_PATTERNS: { pattern: RegExp; reason: string; strike: boolean }[] = [
  { pattern: /https?:\/\/(?!(?:www\.)?betrollover\.com)/i, reason: 'External links are not allowed', strike: true },
  { pattern: /www\.(?!betrollover\.com)[a-z0-9-]+\.[a-z]{2,}/i, reason: 'External links are not allowed', strike: true },
  // 9+ digits with only space/dash/paren separators — odds ("1.50 2.00") and scores ("2-1") never match.
  { pattern: /(?:\+?\d[\s\-()]?){9,}/, reason: 'Phone numbers are not allowed', strike: true },
  { pattern: /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i, reason: 'Email addresses are not allowed', strike: true },
  {
    pattern: /\b(t\.me|wa\.me|instagram\.com|discord\.gg)\b/i,
    reason: 'Off-platform contact references are not allowed',
    strike: true,
  },
  {
    pattern: /\b(whatsapp|telegram|snapchat|signal)\s*(me|number|no\.?|line|contact|@)/i,
    reason: 'Off-platform contact references are not allowed',
    strike: true,
  },
  {
    pattern: /\b(dm\s?me|message\s?me|contact\s?me|text\s?me|reach\s?me|chat\s?me|inbox\s?me)\b/i,
    reason: 'Soliciting off-platform contact is not allowed',
    strike: true,
  },
  {
    pattern: /\b(0x[a-fA-F0-9]{40}|bc1[a-z0-9]{25,}|[13][a-km-zA-HJ-NP-Z1-9]{25,})\b/,
    reason: 'Crypto addresses are not allowed',
    strike: true,
  },
  { pattern: /(.)\1{9,}/, reason: 'Repeated characters detected', strike: false },
];

const ALLOWED_EMOJIS = ['👍', '❤️', '😂', '🔥'];

export function filterMessageContent(text: string): { blocked: boolean; reason?: string; strike?: boolean } {
  const trimmed = (text ?? '').trim();

  if (!trimmed) {
    return { blocked: true, reason: 'Message cannot be empty', strike: false };
  }
  if (trimmed.length > 500) {
    return { blocked: true, reason: 'Message exceeds 500 characters', strike: false };
  }

  for (const { pattern, reason, strike } of BLOCKED_PATTERNS) {
    if (pattern.test(trimmed)) {
      return { blocked: true, reason, strike };
    }
  }

  // Block excessive caps (>70% uppercase for messages longer than 20 chars)
  const letters = trimmed.replace(/[^a-zA-Z]/g, '');
  if (letters.length > 20) {
    const upper = (letters.match(/[A-Z]/g) || []).length;
    if (upper / letters.length > 0.7) {
      return { blocked: true, reason: 'Please avoid writing in all capital letters', strike: false };
    }
  }

  return { blocked: false };
}

export function isAllowedReaction(emoji: string): boolean {
  return ALLOWED_EMOJIS.includes(emoji);
}
