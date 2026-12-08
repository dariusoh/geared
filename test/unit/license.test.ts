import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CachedLicense, needsVerify, paidKind, planLabel, planStatus, SponsorData, trialDaysLeft } from '../../src/license/entitlement';
import { DAY_MS, GRACE_MS, STALE_MS, TRIAL_DAYS, YEAR_MS } from '../../src/license/plan';
import { checkSponsor, GRAPHQL_URL, interpret } from '../../src/license/sponsors';

const data = (over: Partial<SponsorData>): SponsorData => ({ login: 'fan', totalCentsLastYear: 0, sponsorship: null, ...over });
const monthly = (dollars: number, active = true) => ({
  isActive: active,
  isOneTimePayment: false,
  createdAt: '2026-01-01T00:00:00Z',
  tier: { monthlyPriceInDollars: dollars, isOneTime: false },
});

describe('paidKind', () => {
  it('accepts an active monthly sponsorship of $1 or more', () => {
    assert.equal(paidKind(data({ sponsorship: monthly(1) })), 'monthly');
    assert.equal(paidKind(data({ sponsorship: monthly(5) })), 'monthly');
  });
  it('accepts $12 or more paid in the last year', () => {
    assert.equal(paidKind(data({ totalCentsLastYear: 1200 })), 'yearly');
    assert.equal(paidKind(data({ totalCentsLastYear: 1199 })), 'none');
  });
  it('rejects inactive, free, one-time-as-monthly and missing data', () => {
    assert.equal(paidKind(data({ sponsorship: monthly(1, false) })), 'none');
    assert.equal(paidKind(data({ sponsorship: monthly(0) })), 'none');
    assert.equal(paidKind(data({ sponsorship: { ...monthly(12), isOneTimePayment: true }, totalCentsLastYear: 0 })), 'none');
    assert.equal(paidKind(data({ sponsorship: { ...monthly(12), tier: null } })), 'none');
    assert.equal(paidKind(data({ totalCentsLastYear: null })), 'none');
  });
  it('lets a one-time $12 payment count through the yearly total', () => {
    assert.equal(paidKind(data({ sponsorship: { ...monthly(12), isOneTimePayment: true, tier: { monthlyPriceInDollars: 12, isOneTime: true } }, totalCentsLastYear: 1200 })), 'yearly');
  });
});

describe('planStatus', () => {
  const now = 1_800_000_000_000;
  const cache = (kind: CachedLicense['kind'], ageMs: number, login = 'fan'): CachedLicense => ({ login, kind, verifiedAt: now - ageMs });
  const trialOver = now - (TRIAL_DAYS + 1) * DAY_MS;

  it('gives a 14-day trial from the first start', () => {
    assert.deepEqual(planStatus(now, now, undefined), { plan: 'trial', pro: true, trialDaysLeft: TRIAL_DAYS, login: undefined });
    assert.equal(planStatus(now, now - 13.5 * DAY_MS, undefined).trialDaysLeft, 1);
    assert.equal(planStatus(now, trialOver, undefined).plan, 'free');
    assert.equal(trialDaysLeft(now + 5 * DAY_MS, now), TRIAL_DAYS);
  });
  it('trusts a fresh check, then a 7-day offline grace, then nothing', () => {
    assert.equal(planStatus(now, trialOver, cache('monthly', STALE_MS)).plan, 'pro-monthly');
    assert.equal(planStatus(now, trialOver, cache('yearly', 1000)).plan, 'pro-yearly');
    const grace = planStatus(now, trialOver, cache('monthly', STALE_MS + 1));
    assert.equal(grace.plan, 'grace');
    assert.equal(grace.pro, true);
    assert.equal(planStatus(now, trialOver, cache('monthly', GRACE_MS + 1)).plan, 'free');
    assert.equal(planStatus(now, trialOver, cache('none', 0)).plan, 'free');
  });
  it('ignores a cached answer for another GitHub account', () => {
    assert.equal(planStatus(now, trialOver, cache('monthly', 0, 'someone'), 'fan').plan, 'free');
    assert.equal(planStatus(now, trialOver, cache('monthly', 0, 'FAN'), 'fan').plan, 'pro-monthly');
    assert.equal(needsVerify(cache('monthly', 0, 'someone'), now, 'fan'), true);
  });
  it('does not trust a check dated in the future', () => {
    assert.equal(planStatus(now, trialOver, cache('monthly', -2 * 60 * 60 * 1000)).plan, 'free');
    assert.equal(needsVerify(cache('monthly', -2 * 60 * 60 * 1000), now), true);
    assert.equal(needsVerify(cache('monthly', 1000), now), false);
    assert.equal(needsVerify(cache('monthly', STALE_MS + 1), now), true);
  });
  it('labels every plan', () => {
    assert.equal(planLabel({ plan: 'trial', pro: true, trialDaysLeft: 1 }), 'Pro trial, 1 day left');
    assert.equal(planLabel({ plan: 'free', pro: false }), 'Free');
  });
});

describe('GitHub answer', () => {
  const ok = (user: unknown, total: unknown = 0) => ({ data: { viewer: { login: 'fan', totalSponsorshipAmountAsSponsorInCents: total }, user } });
  it('reads a sponsorship', () => {
    const r = interpret(200, ok({ sponsorshipForViewerAsSponsor: monthly(1) }, 100));
    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.data.login, 'fan');
      assert.equal(r.data.totalCentsLastYear, 100);
      assert.equal(paidKind(r.data), 'monthly');
    }
  });
  it('reads "not a sponsor"', () => {
    const r = interpret(200, ok({ sponsorshipForViewerAsSponsor: null }));
    assert.ok(r.ok && paidKind(r.data) === 'none');
  });
  it('sorts failures into auth, network and config', () => {
    const err = (s: number, b: unknown) => {
      const r = interpret(s, b);
      return r.ok ? 'ok' : r.error;
    };
    assert.equal(err(401, {}), 'auth');
    assert.equal(err(200, { errors: [{ type: 'INSUFFICIENT_SCOPES' }] }), 'auth');
    assert.equal(err(403, {}), 'network');
    assert.equal(err(429, {}), 'network');
    assert.equal(err(502, {}), 'network');
    assert.equal(err(200, 'not json'), 'network');
    assert.equal(err(200, { data: null, errors: [{ message: 'x' }] }), 'network');
    assert.equal(err(200, ok(null)), 'config');
  });
  it('treats a partial answer as a failed check, never as "not a sponsor"', () => {
    const err = (b: unknown) => {
      const r = interpret(200, b);
      return r.ok ? 'ok' : r.error;
    };
    const partial = { ...ok({ sponsorshipForViewerAsSponsor: null }, 0), errors: [{ type: 'SERVICE_UNAVAILABLE', message: 'resolver failed' }] };
    assert.equal(err(partial), 'network');
    assert.equal(err(ok({})), 'network');
    assert.equal(err(ok(undefined)), 'network');
    assert.equal(err(ok({ sponsorshipForViewerAsSponsor: null })), 'ok');
  });
  it('survives odd tier shapes', () => {
    const r = interpret(200, ok({ sponsorshipForViewerAsSponsor: { isActive: true, isOneTimePayment: false, tier: { monthlyPriceInDollars: '5' } } }));
    assert.ok(r.ok && paidKind(r.data) === 'none');
  });
});

describe('checkSponsor', () => {
  it('posts the query with a one-year window and the token', async () => {
    const now = Date.UTC(2026, 11, 8);
    let seen: { url: string; init: { headers: Record<string, string>; body: string } } | undefined;
    const fake = async (url: string, init: unknown) => {
      seen = { url, init: init as never };
      return { status: 200, json: async () => ({ data: { viewer: { login: 'fan', totalSponsorshipAmountAsSponsorInCents: 1200 }, user: { sponsorshipForViewerAsSponsor: null } } }) };
    };
    const r = await checkSponsor('tok', now, fake as never);
    assert.ok(r.ok && paidKind(r.data) === 'yearly');
    assert.equal(seen?.url, GRAPHQL_URL);
    assert.equal(seen?.init.headers.Authorization, 'bearer tok');
    const body = JSON.parse(seen!.init.body);
    assert.equal(body.variables.seller, 'dariusoh');
    assert.equal(body.variables.since, new Date(now - YEAR_MS).toISOString());
  });
  it('gives up after the timeout', async () => {
    const hang = (_u: string, init: { signal: AbortSignal }) =>
      new Promise((_r, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    const r = await checkSponsor('tok', Date.now(), hang as never, 30);
    assert.equal(r.ok, false);
    assert.ok(!r.ok && r.error === 'network' && /in time/.test(r.message));
  });
  it('reports a network failure', async () => {
    const r = await checkSponsor('tok', Date.now(), (async () => {
      throw new Error('ECONNREFUSED');
    }) as never);
    assert.ok(!r.ok && r.error === 'network' && /ECONNREFUSED/.test(r.message));
  });
});
