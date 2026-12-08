// Pricing and licensing constants, in one place.

/** GitHub account that receives sponsorships. */
export const SELLER = 'dariusoh';
export const SPONSOR_URL = `https://github.com/sponsors/${SELLER}`;
export const MONTHLY_URL = `${SPONSOR_URL}?frequency=recurring`;
export const YEARLY_URL = `${SPONSOR_URL}?frequency=one-time`;

export const MONTHLY_MIN_DOLLARS = 1;
/** $12 paid in the last 365 days unlocks Pro (the one-time "1 year" tier). */
export const YEARLY_CENTS = 1200;
export const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export const TRIAL_DAYS = 14;
export const DAY_MS = 24 * 60 * 60 * 1000;
/** A verified result is trusted this long before it is checked again. */
export const STALE_MS = 12 * 60 * 60 * 1000;
/** If GitHub cannot be reached, a verified Pro result keeps working this long. */
export const GRACE_MS = 7 * DAY_MS;

/** Set to true in a patch release to make every feature free (for example if verification breaks). */
export const ALL_FREE = false;

/** Free-plan limits. Items past a limit stay in settings and work again with Pro. */
export const FREE_LIMITS = {
  macros: 3,
  terminalLayouts: 2,
  snippets: 5,
  statusButtons: 3,
  extensionSets: 1,
  layouts: 2,
};

export type ProFeature =
  | 'themeForge'
  | 'externalTerminal'
  | 'focusFollowsMouse'
  | 'workspaceConfig'
  | 'workspaceShortcuts'
  | 'setupTransfer'
  | 'unlimited';

export const PRO_FEATURE_NAMES: Record<ProFeature, string> = {
  themeForge: 'Theme Forge',
  externalTerminal: 'External terminals',
  focusFollowsMouse: 'Focus follows mouse',
  workspaceConfig: 'Workspace config file (.vscode/geared.json)',
  workspaceShortcuts: 'Shortcuts for one workspace only',
  setupTransfer: 'Export and import your setup',
  unlimited: 'Unlimited macros, terminal layouts, snippets, buttons and sets',
};
