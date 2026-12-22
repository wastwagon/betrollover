import { buildInjuryAlerts, injuryAlertMessage, type NewInjuryForAlert } from './injury-alerts.service';

const now = new Date('2026-12-22T12:00:00Z');
const upcoming = new Date('2026-12-24T15:00:00Z');

function injury(overrides: Partial<NewInjuryForAlert> = {}): NewInjuryForAlert {
  return {
    fixtureId: 10,
    matchLabel: 'Arsenal vs Chelsea',
    matchDate: upcoming,
    teamName: 'Arsenal',
    playerName: 'B. Saka',
    ...overrides,
  };
}

describe('buildInjuryAlerts', () => {
  it('sends one alert per tipster per fixture with all new absentees', () => {
    const alerts = buildInjuryAlerts(
      [injury(), injury({ teamName: 'Chelsea', playerName: 'R. James' })],
      [
        { fixtureId: 10, userId: 1 },
        { fixtureId: 10, userId: 1 },
        { fixtureId: 10, userId: 2 },
      ],
      now,
    );
    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toEqual({
      userId: 1,
      fixtureId: 10,
      matchLabel: 'Arsenal vs Chelsea',
      players: ['B. Saka (Arsenal)', 'R. James (Chelsea)'],
    });
  });

  it('ignores fixtures that already kicked off and picks on other fixtures', () => {
    const alerts = buildInjuryAlerts(
      [injury({ fixtureId: 11, matchDate: new Date('2026-12-21T15:00:00Z') }), injury()],
      [
        { fixtureId: 11, userId: 1 },
        { fixtureId: 99, userId: 2 },
      ],
      now,
    );
    expect(alerts).toEqual([]);
  });

  it('truncates long absentee lists in the message', () => {
    const players = Array.from({ length: 7 }, (_, i) => `P${i} (Arsenal)`);
    const msg = injuryAlertMessage({ userId: 1, fixtureId: 10, matchLabel: 'Arsenal vs Chelsea', players });
    expect(msg).toContain('P0 (Arsenal), P1 (Arsenal), P2 (Arsenal), P3 (Arsenal), P4 (Arsenal) and 2 more');
  });
});
