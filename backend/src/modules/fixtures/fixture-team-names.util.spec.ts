import { extractTeamNames, isPlaceholderTeamNames, repairPlaceholderPickLabels } from './fixture-team-names.util';

describe('fixture team name utils', () => {
  it('detects API-Sports placeholder names', () => {
    expect(isPlaceholderTeamNames('Home', 'Away')).toBe(true);
    expect(isPlaceholderTeamNames(' Home ', 'Away ')).toBe(true);
    expect(isPlaceholderTeamNames('Hearts', 'Away')).toBe(false);
  });

  it('falls back to placeholders when the payload has no team names', () => {
    expect(extractTeamNames({})).toEqual({ home: 'Home', away: 'Away' });
    expect(extractTeamNames({ teams: { home: { name: 'Hearts of Oak' }, away: { name: 'Kotoko' } } })).toEqual({
      home: 'Hearts of Oak',
      away: 'Kotoko',
    });
  });

  it('rewrites coupon titles before pick labels so the title join still matches', async () => {
    const query = jest.fn().mockResolvedValue(undefined);
    await repairPlaceholderPickLabels(query);
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[0][0]).toContain('UPDATE accumulator_tickets');
    expect(query.mock.calls[1][0]).toContain('UPDATE accumulator_picks');
    for (const [sql] of query.mock.calls) {
      expect(sql).toContain("NOT (f.home_team_name = 'Home' AND f.away_team_name = 'Away')");
    }
  });
});
