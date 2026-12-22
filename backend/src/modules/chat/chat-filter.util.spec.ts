import { filterMessageContent, isAllowedReaction } from './chat-filter.util';

describe('filterMessageContent', () => {
  it.each([
    'Arsenal 2.10, draw 3.40, Chelsea 3.20',
    'Odds 1.50 2.00 1.85 for the treble',
    'Final score 2-1, last week 3-3 and 1-0',
    'Over 2.5 goals at 1.72 looks good',
    'Join the BetRollover telegram channel for alerts',
    'Check https://betrollover.com/marketplace for the pick',
    'Man Utd vs Liverpool BTTS',
  ])('allows football talk: %s', (text) => {
    expect(filterMessageContent(text).blocked).toBe(false);
  });

  it.each([
    ['Call me on 0244 123 456', 'Phone'],
    ['+233 24 412 3456', 'Phone'],
    ['visit https://spam.example.com now', 'External links'],
    ['email me at tips@example.com', 'Email'],
    ['join t.me/mytips', 'Off-platform'],
    ['whatsapp me for vip', 'Off-platform'],
    ['dm me for fixed games', 'Soliciting'],
  ])('blocks contact details with a strike: %s', (text, reason) => {
    const res = filterMessageContent(text);
    expect(res.blocked).toBe(true);
    expect(res.strike).toBe(true);
    expect(res.reason).toContain(reason);
  });

  it('rejects shouting and repeats without a strike', () => {
    expect(filterMessageContent('THIS IS A GUARANTEED WIN TODAY BOYS').strike).toBe(false);
    expect(filterMessageContent('goaaaaaaaaaaaaal').strike).toBe(false);
    expect(filterMessageContent('   ').strike).toBe(false);
  });

  it('only allows the four reactions', () => {
    expect(isAllowedReaction('🔥')).toBe(true);
    expect(isAllowedReaction('💩')).toBe(false);
  });
});
