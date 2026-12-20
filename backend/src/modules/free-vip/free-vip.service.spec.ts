import { BadRequestException } from '@nestjs/common';
import { FreeVipService, currentStreak } from './free-vip.service';

describe('free-vip service', () => {
  it('computes the current streak from newest to oldest', () => {
    expect(currentStreak([])).toBeNull();
    expect(currentStreak(['won', 'won', 'lost', 'won'])).toEqual({ result: 'won', count: 2 });
    expect(currentStreak(['lost', 'won'])).toEqual({ result: 'lost', count: 1 });
  });

  it('only accepts the offered waitlist prices', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const svc = new FreeVipService({ query } as never);
    await expect(svc.joinWaitlist(1, { priceGhs: 7 })).rejects.toBeInstanceOf(BadRequestException);
    expect(query).not.toHaveBeenCalled();

    await expect(svc.joinWaitlist(1, { priceGhs: 50, source: 'home' })).resolves.toEqual({ joined: true, priceGhs: 50 });
    expect(query).toHaveBeenCalledWith(expect.stringContaining('free_vip_waitlist'), [1, 50, 'home']);

    await expect(svc.joinWaitlist(2, {})).resolves.toEqual({ joined: true, priceGhs: null });
  });
});
