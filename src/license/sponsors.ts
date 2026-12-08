// Ask GitHub whether the signed-in account sponsors the seller. Needs a token with read:user.
import type { SponsorData, Sponsorship } from './entitlement';
import { SELLER, YEAR_MS } from './plan';

export type VerifyError = 'auth' | 'network' | 'config';

export type VerifyResult = { ok: true; data: SponsorData } | { ok: false; error: VerifyError; message: string };

export const GRAPHQL_URL = 'https://api.github.com/graphql';

export const QUERY = `query($seller: String!, $since: DateTime!) {
  viewer {
    login
    totalSponsorshipAmountAsSponsorInCents(sponsorableLogins: [$seller], since: $since)
  }
  user(login: $seller) {
    sponsorshipForViewerAsSponsor(activeOnly: false) {
      isActive
      isOneTimePayment
      createdAt
      tier { monthlyPriceInDollars isOneTime }
    }
  }
}`;

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{
  status: number;
  json(): Promise<unknown>;
}>;

function asSponsorship(v: unknown): Sponsorship | null {
  if (!v || typeof v !== 'object') {
    return null;
  }
  const o = v as Record<string, unknown>;
  const t = o.tier && typeof o.tier === 'object' ? (o.tier as Record<string, unknown>) : null;
  return {
    isActive: o.isActive === true,
    isOneTimePayment: o.isOneTimePayment === true,
    createdAt: typeof o.createdAt === 'string' ? o.createdAt : '',
    tier: t
      ? {
          monthlyPriceInDollars: typeof t.monthlyPriceInDollars === 'number' ? t.monthlyPriceInDollars : 0,
          isOneTime: t.isOneTime === true,
        }
      : null,
  };
}

/** Turn a GraphQL reply into SponsorData or an error class. Exported for tests. */
export function interpret(status: number, body: unknown): VerifyResult {
  if (status === 401) {
    return { ok: false, error: 'auth', message: 'GitHub did not accept the sign-in. Sign in again.' };
  }
  if (status === 403 || status === 429 || status >= 500) {
    return { ok: false, error: 'network', message: `GitHub is busy (HTTP ${status}). Will try again later.` };
  }
  if (status !== 200 || !body || typeof body !== 'object') {
    return { ok: false, error: 'network', message: `Unexpected answer from GitHub (HTTP ${status}).` };
  }
  const b = body as { data?: unknown; errors?: unknown };
  const errors = Array.isArray(b.errors) ? (b.errors as { type?: string; message?: string }[]) : [];
  if (errors.some((e) => e && e.type === 'INSUFFICIENT_SCOPES')) {
    return { ok: false, error: 'auth', message: 'The GitHub sign-in is missing the read:user permission. Sign in again.' };
  }
  const data = b.data && typeof b.data === 'object' ? (b.data as Record<string, unknown>) : undefined;
  const viewer = data?.viewer && typeof data.viewer === 'object' ? (data.viewer as Record<string, unknown>) : undefined;
  if (!viewer || typeof viewer.login !== 'string') {
    const msg = errors.map((e) => e?.message).filter(Boolean).join('; ') || 'no account in the answer';
    return { ok: false, error: 'network', message: `GitHub answer could not be read: ${msg}` };
  }
  if (errors.some((e) => e && e.type === 'NOT_FOUND') || data?.user === null) {
    return { ok: false, error: 'config', message: `GitHub has no account named ${SELLER}.` };
  }
  // A normal answer has no errors. Any other error leaves fields null that would read as "not a sponsor",
  // so it counts as a failed check (cached Pro and its grace period stay) rather than an answer.
  if (errors.length) {
    const msg = errors.map((e) => e?.message).filter(Boolean).join('; ') || 'unknown error';
    return { ok: false, error: 'network', message: `GitHub answered only in part: ${msg}` };
  }
  const user = data?.user && typeof data.user === 'object' ? (data.user as Record<string, unknown>) : undefined;
  if (!user || !('sponsorshipForViewerAsSponsor' in user)) {
    return { ok: false, error: 'network', message: 'GitHub answer could not be read: no sponsorship field' };
  }
  const total = viewer.totalSponsorshipAmountAsSponsorInCents;
  return {
    ok: true,
    data: {
      login: viewer.login,
      totalCentsLastYear: typeof total === 'number' ? total : null,
      sponsorship: asSponsorship(user?.sponsorshipForViewerAsSponsor),
    },
  };
}

export async function checkSponsor(
  token: string,
  now: number,
  fetchFn: FetchLike = fetch as unknown as FetchLike,
  timeoutMs = 10_000,
): Promise<VerifyResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(GRAPHQL_URL, {
      method: 'POST',
      headers: {
        Authorization: `bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'geared-vscode',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        query: QUERY,
        variables: { seller: SELLER, since: new Date(now - YEAR_MS).toISOString() },
      }),
      signal: controller.signal,
    });
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      body = undefined;
    }
    return interpret(res.status, body);
  } catch (e) {
    const aborted = e instanceof Error && e.name === 'AbortError';
    return {
      ok: false,
      error: 'network',
      message: aborted ? 'GitHub did not answer in time.' : `Could not reach GitHub: ${e instanceof Error ? e.message : String(e)}`,
    };
  } finally {
    clearTimeout(timer);
  }
}
