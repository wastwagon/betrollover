/**
 * Public 7-day educational rollover — AccaSure1X2 only.
 * One 2-fold per plan day. Win Day N → roll to Day N+1; win Day 7 → harvest & new cycle at Day 1.
 * Loss cuts the run and starts Day 1. Auto-attaches after AccaSure1X2 publish; admin can still attach manually.
 * Live tips on this board are free for logged-in users; while Free VIP is on they are open to everyone.
 * Settled tips are public. Not a payout. Selection rules on AccaSure1X2 are unchanged.
 */

import { ACCA_DESK_TIME_SLOTS, type AccaDeskSlotKey } from './acca-desk-slots';
import { VIP_PACKAGE_OWNER_USERNAME } from './vip-roster.config';
import { VIP_TIPSTER } from './vip-tipster.config';

/** Rollover board owner. Do not create a new account. */
export const ROLLOVER_OWNER_USERNAME = VIP_PACKAGE_OWNER_USERNAME;

export const ROLLOVER_OWNER_DISPLAY_FALLBACK = 'Match Winner Tips';

/**
 * Free public Telegram face. Sure · Two-Fold (SureTwoFold).
 * Do not reuse ROLLOVER_OWNER for the channel allowlist — VIP roster must not post full slips there.
 */
export const PUBLIC_CHANNEL_SURE_USERNAME = VIP_TIPSTER.username;

/** Plan length: Day 1 stake → roll through Day 7 → finish / take-profit example → restart. */
export const ROLLOVER_PLAN_DAYS = 7;
/** Example-money multiplier for empty / future days (VIP combined band ~1.50–1.99). */
export const ROLLOVER_TARGET_ODDS = 1.6;
/** Public board starting example stake (GHS). */
export const ROLLOVER_EXAMPLE_STAKE_GHS = 100;
/** Show cash figures for every plan day. */
export const ROLLOVER_EXAMPLE_MAX_MONEY_DAY = ROLLOVER_PLAN_DAYS;
export const ROLLOVER_TIMEZONE = process.env.PREDICTION_TIMEZONE || 'Africa/Accra';

/** VIP can publish every Acca Desk window, including Midnight. */
export const ROLLOVER_SLOT_ORDER: AccaDeskSlotKey[] = ACCA_DESK_TIME_SLOTS.map((s) => s.key);
