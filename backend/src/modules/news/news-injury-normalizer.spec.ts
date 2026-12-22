import {
  injuryArticleCopy,
  injuryArticleSlug,
  isLegacyInjuryContent,
  normalizeInjuryRow,
} from './news-injury-normalizer';

describe('news-injury-normalizer', () => {
  it('builds a multi-paragraph article with opponent, league and teammates', () => {
    const injury = normalizeInjuryRow(
      {
        player: { id: 10, name: 'A. Vergara', type: 'Missing Fixture', reason: 'Injury' },
        team: { id: 492, name: 'Napoli' },
        fixture: { id: 1550239, date: '2026-12-20T19:45:00+00:00' },
        league: { id: 135, name: 'Serie A' },
      },
      'football',
    )!;
    expect(injury.fixtureApiId).toBe(1550239);
    expect(injury.leagueName).toBe('Serie A');

    const { content } = injuryArticleCopy(injury, '2026-12-20', {
      opponentName: 'Inter',
      isHome: false,
      teammatesOut: ['A. Vergara', 'A. Meret', 'A. Rrahmani'],
    });
    expect(content).toContain("Napoli's trip to Inter (Serie A) on 2026-12-20");
    expect(content).toContain('also without A. Meret and A. Rrahmani');
    expect(content).not.toContain('without A. Vergara');
    expect(content.split('\n\n').length).toBeGreaterThanOrEqual(3);
    expect(isLegacyInjuryContent(content)).toBe(false);
  });

  it('detects the old single-paragraph template', () => {
    expect(isLegacyInjuryContent("Team news update: X will be unavailable for Y's upcoming game.")).toBe(true);
    expect(isLegacyInjuryContent('Hand-written article')).toBe(false);
  });

  it('normalizes football injury rows with fixture date', () => {
    const row = normalizeInjuryRow(
      {
        player: { id: 10, name: 'John Doe', type: 'Missing Fixture', reason: 'Knee Injury' },
        team: { id: 33, name: 'Manchester United' },
        fixture: { id: 1, date: '2026-03-15T15:00:00+00:00' },
      },
      'football',
    );
    expect(row).toMatchObject({
      playerId: 10,
      playerName: 'John Doe',
      teamId: 33,
      teamName: 'Manchester United',
      type: 'Missing Fixture',
      reason: 'Knee Injury',
    });
    expect(row?.publishedAt.toISOString()).toContain('2026-03-15');
    expect(row?.imageUrl).toBeNull();
  });

  it('uses the player photo, falling back to the team logo', () => {
    const withPhoto = normalizeInjuryRow(
      {
        player: { id: 10, name: 'John Doe', photo: 'https://media.api-sports.io/football/players/10.png' },
        team: { id: 33, name: 'Manchester United', logo: 'https://media.api-sports.io/football/teams/33.png' },
      },
      'football',
    );
    expect(withPhoto?.imageUrl).toBe('https://media.api-sports.io/football/players/10.png');

    const logoOnly = normalizeInjuryRow(
      {
        player: { id: 10, name: 'John Doe', photo: '' },
        team: { id: 33, name: 'Manchester United', logo: 'https://media.api-sports.io/football/teams/33.png' },
      },
      'football',
    );
    expect(logoOnly?.imageUrl).toBe('https://media.api-sports.io/football/teams/33.png');
  });

  it('normalizes american football injury rows with game date', () => {
    const row = normalizeInjuryRow(
      {
        player: { id: 99, name: 'Patrick Mahomes', type: 'Out', reason: 'Ankle' },
        team: { id: 7, name: 'Kansas City Chiefs' },
        game: { id: 501, date: '2026-01-12T18:00:00+00:00' },
      },
      'american_football',
    );
    expect(row?.playerName).toBe('Patrick Mahomes');
    expect(row?.teamName).toBe('Kansas City Chiefs');
  });

  it('prefixes non-football injury slugs', () => {
    expect(injuryArticleSlug('football', 1, 2, '2026-03-15')).toBe('injury-1-2-2026-03-15');
    expect(injuryArticleSlug('american_football', 1, 2, '2026-03-15')).toBe(
      'american_football-injury-1-2-2026-03-15',
    );
  });

  it('returns null when player or team is missing', () => {
    expect(normalizeInjuryRow({ team: { id: 1, name: 'Team' } }, 'football')).toBeNull();
    expect(normalizeInjuryRow({ player: { id: 1, name: 'Player' } }, 'football')).toBeNull();
  });
});
