// Licensing inside VS Code: GitHub sign-in, verification on a timer, trial record, the upgrade prompt.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { CachedLicense, PlanStatus, needsVerify, paidKind, planLabel, planStatus } from './entitlement';
import { ALL_FREE, MONTHLY_URL, PRO_FEATURE_NAMES, ProFeature, SPONSOR_URL, YEARLY_URL } from './plan';
import { checkSponsor } from './sponsors';

const SCOPES = ['read:user'];
const CACHE_KEY = 'geared.license.v1';
const TRIAL_KEY = 'geared.trialStart';
const CHECK_EVERY_MS = 60 * 60 * 1000;

/** Trial start is also kept outside VS Code's profile folder, so a fresh profile does not restart it. */
function trialFile(): string {
  return path.join(os.homedir(), '.geared', 'trial.json');
}

function readTrialFile(): number | undefined {
  try {
    const v = JSON.parse(fs.readFileSync(trialFile(), 'utf8')) as { start?: unknown };
    return typeof v.start === 'number' && Number.isFinite(v.start) ? v.start : undefined;
  } catch {
    return undefined;
  }
}

function writeTrialFile(start: number): void {
  try {
    fs.mkdirSync(path.dirname(trialFile()), { recursive: true });
    const tmp = `${trialFile()}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ start }), 'utf8');
    fs.renameSync(tmp, trialFile());
  } catch {
    // Read-only home folder: the profile copy still holds the date.
  }
}

export class LicenseManager implements vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<PlanStatus>();
  readonly onDidChange = this.emitter.event;
  private readonly disposables: vscode.Disposable[] = [];
  private generation = 0;
  private inFlight: Promise<void> | undefined;
  private interactiveRunning = false;
  private currentLogin: string | undefined;
  private lastMessage: string | undefined;
  private timer: NodeJS.Timeout | undefined;
  private trialStart: number;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly log: vscode.OutputChannel,
    private readonly now: () => number = Date.now,
  ) {
    this.trialStart = this.loadTrialStart();
    this.disposables.push(
      this.emitter,
      vscode.authentication.onDidChangeSessions((e) => {
        // A sign-in started by our own "Activate Pro" also fires this; that run handles its own result.
        if (e.provider.id === 'github' && !this.interactiveRunning) {
          this.generation++;
          void this.refresh(false);
        }
      }),
    );
  }

  private loadTrialStart(): number {
    const fromProfile = this.context.globalState.get<number>(TRIAL_KEY);
    const fromFile = readTrialFile();
    const known = [fromProfile, fromFile].filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const start = known.length ? Math.min(...known) : this.now();
    if (fromProfile !== start) {
      void this.context.globalState.update(TRIAL_KEY, start);
    }
    if (fromFile !== start) {
      writeTrialFile(start);
    }
    return start;
  }

  private get cached(): CachedLicense | undefined {
    return this.context.globalState.get<CachedLicense>(CACHE_KEY);
  }

  status(): PlanStatus {
    if (ALL_FREE) {
      return { plan: 'pro-yearly', pro: true };
    }
    return planStatus(this.now(), this.trialStart, this.cached, this.currentLogin);
  }

  isPro(): boolean {
    const s = this.status();
    if (s.pro && s.plan !== 'trial' && needsVerify(this.cached, this.now(), this.currentLogin)) {
      void this.refresh(false);
    }
    return s.pro;
  }

  lastError(): string | undefined {
    return this.lastMessage;
  }

  /** Start background checks: one now (silent), then hourly. */
  start(): void {
    void this.refresh(false);
    this.timer = setInterval(() => void this.refresh(false), CHECK_EVERY_MS);
  }

  /**
   * Verify with GitHub. `interactive` may show the sign-in; otherwise only an existing session is used.
   * Results that arrive after a sign-out or account change are dropped.
   */
  async refresh(interactive: boolean, opts: { chooseAccount?: boolean } = {}): Promise<void> {
    if (!interactive && this.inFlight) {
      return this.inFlight;
    }
    if (interactive) {
      this.interactiveRunning = true;
    }
    const run = this.verify(interactive, opts);
    this.inFlight = run;
    try {
      await run;
    } finally {
      if (this.inFlight === run) {
        this.inFlight = undefined;
      }
      if (interactive) {
        this.interactiveRunning = false;
      }
    }
  }

  private async verify(interactive: boolean, opts: { chooseAccount?: boolean }): Promise<void> {
    const gen = ++this.generation;
    let session: vscode.AuthenticationSession | undefined;
    try {
      if (interactive) {
        const options: vscode.AuthenticationGetSessionOptions = opts.chooseAccount
          ? { clearSessionPreference: true, forceNewSession: { detail: 'Choose the GitHub account that sponsors Geared.' } }
          : { createIfNone: true };
        session = await vscode.authentication.getSession('github', SCOPES, options);
      } else {
        session = await vscode.authentication.getSession('github', SCOPES, { silent: true });
      }
    } catch (e) {
      this.log.appendLine(`[license] sign-in cancelled or failed: ${e instanceof Error ? e.message : String(e)}`);
      this.lastMessage = 'GitHub sign-in was cancelled.';
      return;
    }
    if (gen !== this.generation) {
      return;
    }
    this.currentLogin = session?.account.label;
    if (!session) {
      this.emit();
      return;
    }
    if (!interactive && !needsVerify(this.cached, this.now(), session.account.label)) {
      this.emit();
      return;
    }
    const result = await checkSponsor(session.accessToken, this.now());
    if (gen !== this.generation) {
      this.log.appendLine('[license] dropped a result that finished after the account changed');
      return;
    }
    if (result.ok) {
      const kind = paidKind(result.data);
      const entry: CachedLicense = { login: result.data.login, kind, verifiedAt: this.now() };
      this.currentLogin = result.data.login;
      await this.context.globalState.update(CACHE_KEY, entry);
      this.lastMessage = undefined;
      this.log.appendLine(`[license] ${result.data.login}: ${kind}`);
    } else {
      this.lastMessage = result.message;
      this.log.appendLine(`[license] ${result.error}: ${result.message}`);
      if (result.error === 'auth') {
        await this.context.globalState.update(CACHE_KEY, {
          login: session.account.label,
          kind: 'none',
          verifiedAt: this.now(),
        } satisfies CachedLicense);
      }
    }
    this.emit();
  }

  /** Forget the verified result on this computer. The GitHub sign-in itself stays. */
  async forget(): Promise<void> {
    this.generation++;
    await this.context.globalState.update(CACHE_KEY, undefined);
    this.currentLogin = undefined;
    this.emit();
  }

  private emit(): void {
    this.emitter.fire(this.status());
  }

  /** Interactive "Activate Pro" flow. */
  async activate(): Promise<void> {
    const pick = await vscode.window.showQuickPick(
      [
        { label: '$(github) Verify with my GitHub account', detail: 'Use the account VS Code is signed in with (or sign in).', id: 'verify' },
        { label: '$(account) Use a different GitHub account', detail: 'Pick or add the account that sponsors Geared.', id: 'choose' },
        { label: '$(heart) Get Pro first', detail: '$1 a month or $12 a year through GitHub Sponsors.', id: 'buy' },
      ],
      { title: 'Activate Geared Pro', placeHolder: planLabel(this.status()) },
    );
    if (!pick) {
      return;
    }
    if (pick.id === 'buy') {
      await this.subscribe();
      return;
    }
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'Checking GitHub Sponsors…' },
      () => this.refresh(true, { chooseAccount: pick.id === 'choose' }),
    );
    const s = this.status();
    if (this.lastMessage) {
      void vscode.window.showWarningMessage(`Geared: ${this.lastMessage}`);
    } else if (s.plan === 'pro-monthly' || s.plan === 'pro-yearly') {
      void vscode.window.showInformationMessage(`Geared Pro is active for ${s.login}. Thank you!`);
    } else {
      const again = await vscode.window.showInformationMessage(
        `${s.login ?? 'This account'} does not sponsor Geared yet. Sponsorships can take a minute to show up.`,
        'Get Pro',
        'Use a Different Account',
      );
      if (again === 'Get Pro') {
        await this.subscribe();
      } else if (again === 'Use a Different Account') {
        await this.refresh(true, { chooseAccount: true });
      }
    }
  }

  async subscribe(): Promise<void> {
    const pick = await vscode.window.showQuickPick(
      [
        { label: '$(star-full) $12 a year', description: 'Most popular', detail: 'One payment of $12 covers 12 months. No recurring subscription.', url: YEARLY_URL },
        { label: '$(calendar) $1 a month', detail: 'Monthly sponsorship. Cancel any time on GitHub.', url: MONTHLY_URL },
      ],
      { title: 'Get Geared Pro', placeHolder: 'Pay through GitHub Sponsors, then run "Geared: Activate Pro"' },
    );
    if (!pick) {
      return;
    }
    await vscode.env.openExternal(vscode.Uri.parse(pick.url));
    const next = await vscode.window.showInformationMessage(
      'After you sponsor on GitHub, come back and verify. It takes a few seconds.',
      'Verify Now',
    );
    if (next === 'Verify Now') {
      await this.activate();
    }
  }

  /**
   * Gate for Pro features. Returns true when allowed; otherwise explains and offers the upgrade.
   */
  async require(feature: ProFeature): Promise<boolean> {
    if (this.isPro()) {
      return true;
    }
    const name = PRO_FEATURE_NAMES[feature];
    const choice = await vscode.window.showInformationMessage(
      `${name} is part of Geared Pro: $1 a month or $12 a year. Your trial has ended.`,
      { modal: true, detail: 'Pro unlocks Theme Forge, external terminals, focus follows mouse, workspace config files and shortcuts, setup export/import, and removes the free limits.' },
      'Get Pro',
      'I Already Sponsor',
    );
    if (choice === 'Get Pro') {
      await this.subscribe();
    } else if (choice === 'I Already Sponsor') {
      await this.activate();
    }
    return this.isPro();
  }

  /** For free-plan limits: true when `count` items may be used. */
  withinLimit(count: number, limit: number): boolean {
    return this.isPro() || count <= limit;
  }

  sponsorUrl(): string {
    return SPONSOR_URL;
  }

  dispose(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
