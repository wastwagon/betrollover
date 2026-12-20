import {
  TELEGRAM_FREE_VIP_GROWTH_POSTS,
  TELEGRAM_GROWTH_POSTS,
  formatGrowthPost,
  formatVipPublicWinPost,
  telegramChannelSeoDescription,
} from './telegram-copy';

describe('telegram copy under Free VIP', () => {
  const prev = process.env.FREE_VIP_ENABLED;

  afterEach(() => {
    if (prev === undefined) delete process.env.FREE_VIP_ENABLED;
    else process.env.FREE_VIP_ENABLED = prev;
  });

  it('drops the paid VIP DM ask while Free VIP is on', () => {
    process.env.FREE_VIP_ENABLED = 'true';
    for (let salt = 0; salt < TELEGRAM_FREE_VIP_GROWTH_POSTS.length; salt++) {
      const post = formatGrowthPost('https://betrollover.com', salt);
      expect(post).not.toMatch(/message @/i);
    }
    expect(telegramChannelSeoDescription()).toContain('Free VIP');
    expect(telegramChannelSeoDescription()).not.toMatch(/message @/i);

    const win = formatVipPublicWinPost({ siteOrigin: 'https://betrollover.com', title: 'Two-Fold', totalOdds: 1.8 });
    expect(win).toMatch(/^Free VIP won/);
    expect(win).not.toMatch(/message @/i);
  });

  it('restores the paid VIP copy when Free VIP is off', () => {
    process.env.FREE_VIP_ENABLED = 'false';
    const posts = Array.from({ length: TELEGRAM_GROWTH_POSTS.length }, (_, i) =>
      formatGrowthPost('https://betrollover.com', i),
    );
    expect(posts.some((p) => /message @/i.test(p))).toBe(true);
    expect(telegramChannelSeoDescription()).toMatch(/message @/i);
    const win = formatVipPublicWinPost({ siteOrigin: 'https://betrollover.com', title: 'Two-Fold' });
    expect(win).toMatch(/^VIP won/);
  });
});
