import {
  isFreeVipEnabled,
  isFreeVipEnvDefault,
  isFreeVipTipster,
  isHouseVipGated,
  setFreeVipOverride,
} from './free-vip';
import { isSubscriptionsEnabled } from './subscriptions-enabled';

describe('free-vip', () => {
  const prev = {
    flag: process.env.FREE_VIP_ENABLED,
    pub: process.env.NEXT_PUBLIC_FREE_VIP_ENABLED,
    subs: process.env.SUBSCRIPTIONS_ENABLED,
  };

  afterEach(() => {
    if (prev.subs === undefined) delete process.env.SUBSCRIPTIONS_ENABLED;
    else process.env.SUBSCRIPTIONS_ENABLED = prev.subs;
    if (prev.flag === undefined) delete process.env.FREE_VIP_ENABLED;
    else process.env.FREE_VIP_ENABLED = prev.flag;
    if (prev.pub === undefined) delete process.env.NEXT_PUBLIC_FREE_VIP_ENABLED;
    else process.env.NEXT_PUBLIC_FREE_VIP_ENABLED = prev.pub;
  });

  it('defaults on', () => {
    delete process.env.FREE_VIP_ENABLED;
    delete process.env.NEXT_PUBLIC_FREE_VIP_ENABLED;
    expect(isFreeVipEnabled()).toBe(true);
    expect(isHouseVipGated()).toBe(false);
  });

  it('can be switched off to restore paid VIP', () => {
    process.env.FREE_VIP_ENABLED = 'false';
    expect(isFreeVipEnabled()).toBe(false);
    expect(isHouseVipGated()).toBe(true);
    expect(isFreeVipTipster('AccaSure1X2', 'acca_desk')).toBe(false);
  });

  it('labels the VIP roster and the Sure · Two-Fold desk only', () => {
    process.env.FREE_VIP_ENABLED = 'true';
    expect(isFreeVipTipster('AccaSure1X2', 'acca_desk')).toBe(true);
    expect(isFreeVipTipster('SureTwoFold', 'vip_desk')).toBe(true);
    expect(isFreeVipTipster('AccaSafe1X2', 'acca_desk')).toBe(false);
    expect(isFreeVipTipster('someone', null)).toBe(false);
  });

  it('hides subscriptions while Free VIP is on, even if SUBSCRIPTIONS_ENABLED=true', () => {
    process.env.SUBSCRIPTIONS_ENABLED = 'true';
    process.env.FREE_VIP_ENABLED = 'true';
    expect(isSubscriptionsEnabled()).toBe(false);
    process.env.FREE_VIP_ENABLED = 'false';
    expect(isSubscriptionsEnabled()).toBe(true);
  });

  it('admin switch overrides the env flag until cleared', () => {
    process.env.FREE_VIP_ENABLED = 'true';
    process.env.SUBSCRIPTIONS_ENABLED = 'true';
    setFreeVipOverride(false);
    try {
      expect(isFreeVipEnabled()).toBe(false);
      expect(isFreeVipEnvDefault()).toBe(true);
      expect(isSubscriptionsEnabled()).toBe(true);
      setFreeVipOverride(null);
      expect(isFreeVipEnabled()).toBe(true);
    } finally {
      setFreeVipOverride(null);
    }
  });
});
