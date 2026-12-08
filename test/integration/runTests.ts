// Starts VS Code with Geared loaded from this folder and runs suite.ts inside it.
// Uses a throwaway profile and extensions folder, so the developer's own VS Code setup is never touched.
// Set GEARED_CODE_EXE to test against an installed VS Code; otherwise the latest stable build is downloaded.
import { runTests } from '@vscode/test-electron';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

async function main(): Promise<void> {
  const root = resolve(__dirname, '..', '..');
  const scratch = mkdtempSync(join(tmpdir(), 'geared-it-'));
  const userData = join(scratch, 'user-data');
  const workspace = join(scratch, 'workspace');
  mkdirSync(join(userData, 'User'), { recursive: true });
  mkdirSync(join(workspace, 'src'), { recursive: true });
  writeFileSync(join(workspace, 'src', 'a.txt'), 'first file\nline two\n');
  writeFileSync(join(workspace, 'src', 'b.txt'), 'second file\nline two\n');
  writeFileSync(
    join(userData, 'User', 'settings.json'),
    JSON.stringify(
      {
        'workbench.startupEditor': 'none',
        'window.restoreWindows': 'none',
        'update.mode': 'none',
        'extensions.autoUpdate': false,
        'telemetry.telemetryLevel': 'off',
        'security.workspace.trust.enabled': false,
        'editor.hover.delay': 300,
      },
      null,
      2,
    ),
  );
  // GEARED_TEST_WINDOW="x,y,width,height" places the test window, e.g. on a second monitor.
  const place = (process.env.GEARED_TEST_WINDOW ?? '').split(',').map(Number);
  if (place.length === 4 && place.every(Number.isFinite)) {
    const [x, y, width, height] = place;
    mkdirSync(join(userData, 'User', 'globalStorage'), { recursive: true });
    writeFileSync(
      join(userData, 'User', 'globalStorage', 'storage.json'),
      JSON.stringify({ windowsState: { lastPluginDevelopmentHostWindow: { uiState: { mode: 1, x, y, width, height } }, openedWindows: [] } }),
    );
  }
  try {
    await runTests({
      vscodeExecutablePath: process.env.GEARED_CODE_EXE || undefined,
      extensionDevelopmentPath: root,
      extensionTestsPath: join(root, 'out-test', 'integration', 'suite.js'),
      launchArgs: [workspace, '--user-data-dir', userData, '--extensions-dir', join(scratch, 'extensions'), '--disable-extensions', '--new-window'],
      extensionTestsEnv: { GEARED_TEST_WORKSPACE: workspace },
    });
  } finally {
    if (!process.env.GEARED_KEEP_TEST_PROFILE) {
      rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    }
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
