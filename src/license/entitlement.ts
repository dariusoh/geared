// Pure licensing decisions: what a GitHub Sponsors answer means, and which plan is in force now.
import { DAY_MS, GRACE_MS, MONTHLY_MIN_DOLLARS, STALE_MS, TRIAL_DAYS, YEARLY_CENTS } from './plan';

export interface SponsorTier {
  monthlyPriceInDollars: number;
  isOneTime: boolean;
}

export interface Sponsorship {
  isActive: boolean;
  isOneTimePayment: boolean;
  createdAt: string;
  tier: SponsorTier | null;
}

/** What GitHub said about the signed-in account. */
export interface SponsorData {
  login: string;
  /** Total paid to the seller in the last 365 days, in US cents. */
  totalCentsLastYear: number | null;
  sponsorship: Sponsorship | null;
}

export type PaidKind = 'monthly' | 'yearly' | 'none';

export function paidKind(d: SponsorData): PaidKind {
  const s = d.sponsorship;
  if (
    s &&
    s.isActive === true &&
    s.isOneTimePayment === false &&
    s.tier &&
    s.tier.isOneTime === false &&
    typeof s.tier.monthlyPriceInDollars === 'number' &&
    s.tier.monthlyPriceInDollars >= MONTHLY_MIN_DOLLARS
  ) {
    return 'monthly';
  }
  if (typeof d.totalCentsLastYear === 'number' && d.totalCentsLastYear >= YEARLY_CENTS) {
    return 'yearly';
  }
  return 'none';
}

/** The last verified answer, stored between sessions. */
export interface CachedLicense {
  login: string;
  kind: PaidKind;
  verifiedAt: number;
}

export type Plan = 'pro-monthly' | 'pro-yearly' | 'grace' | 'trial' | 'free';

export interface PlanStatus {
  plan: Plan;
  pro: boolean;
  login?: string;
  /** Trial days left, rounded up. */
  trialDaysLeft?: number;
  /** For grace: what the last good check found. */
  graceKind?: PaidKind;
}

/** A cache entry that claims to come from the future (clock moved back by more than an hour) is not trusted. */
const FUTURE_TOLERANCE_MS = 60 * 60 * 1000;

export function cacheAge(cached: CachedLicense | undefined, now: number): number | undefined {
  if (!cached || !Number.isFinite(cached.verifiedAt)) {
    return undefined;
  }
  const age = now - cached.verifiedAt;
  if (age < -FUTURE_TOLERANCE_MS) {
    return undefined;
  }
  return Math.max(0, age);
}

export function needsVerify(cached: CachedLicense | undefined, now: number, login?: string): boolean {
  if (login && cached && cached.login.toLowerCase() !== login.toLowerCase()) {
    return true;
  }
  const age = cacheAge(cached, now);
  return age === undefined || age > STALE_MS;
}

export function trialDaysLeft(trialStart: number | undefined, now: number): number {
  if (trialStart === undefined || !Number.isFinite(trialStart)) {
    return 0;
  }
  const start = Math.min(trialStart, now);
  const left = start + TRIAL_DAYS * DAY_MS - now;
  return left > 0 ? Math.ceil(left / DAY_MS) : 0;
}

/**
 * The plan in force. `currentLogin` is the GitHub account VS Code is signed in with right now, if known;
 * a cached answer for a different account is ignored.
 */
export function planStatus(
  now: number,
  trialStart: number | undefined,
  cached: CachedLicense | undefined,
  currentLogin?: string,
): PlanStatus {
  const sameAccount =
    cached !== undefined && (currentLogin === undefined || cached.login.toLowerCase() === currentLogin.toLowerCase());
  const age = sameAccount ? cacheAge(cached, now) : undefined;
  if (cached && sameAccount && age !== undefined && cached.kind !== 'none') {
    if (age <= STALE_MS) {
      return { plan: cached.kind === 'monthly' ? 'pro-monthly' : 'pro-yearly', pro: true, login: cached.login };
    }
    if (age <= GRACE_MS) {
      return { plan: 'grace', pro: true, login: cached.login, graceKind: cached.kind };
    }
  }
  const days = trialDaysLeft(trialStart, now);
  if (days > 0) {
    return { plan: 'trial', pro: true, trialDaysLeft: days, login: sameAccount ? cached?.login : currentLogin };
  }
  return { plan: 'free', pro: false, login: sameAccount ? cached?.login : currentLogin };
}

export function planLabel(s: PlanStatus): string {
  switch (s.plan) {
    case 'pro-monthly':
      return 'Pro (monthly)';
    case 'pro-yearly':
      return 'Pro (yearly)';
    case 'grace':
      return 'Pro (offline, will re-check)';
    case 'trial':
      return `Pro trial, ${s.trialDaysLeft} day${s.trialDaysLeft === 1 ? '' : 's'} left`;
    case 'free':
      return 'Free';
  }
}
