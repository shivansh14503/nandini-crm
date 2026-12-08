import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * How the PDF renderer finds and starts Chromium on a server, and how a failed start is explained. Kept free of
 * Puppeteer so it can be tested on its own; puppeteerRenderer.ts uses it.
 */

/** `PDF_CHROMIUM_NO_SANDBOX`: `auto` turns the sandbox off only where Chrome can't use it (root, or after it said so). */
export type NoSandboxSetting = boolean | 'auto';

export interface ChromiumCandidate {
    path: string;
    source: 'PUPPETEER_EXECUTABLE_PATH' | 'puppeteer download' | 'installed browser';
}

/** Installed Chrome / Chromium / Edge at the usual places, tried after Puppeteer's own download. */
export function installedBrowserPaths(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string[] {
    if (platform === 'win32') {
        const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter((root): root is string => Boolean(root));
        return [
            ...roots.map((root) => path.win32.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe')),
            ...roots.map((root) => path.win32.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe')),
        ];
    }
    if (platform === 'darwin') {
        return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'];
    }
    // The snap build last: its confinement often stops it from running under a service manager.
    return ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'];
}

/**
 * The browser to start: PUPPETEER_EXECUTABLE_PATH when set (used as given, even if missing, so the error names it),
 * else Puppeteer's downloaded Chrome when it is on disk, else the first installed browser found. `tried` lists
 * every path looked at, for the log.
 */
export function resolveChromium(options: {
    configuredPath?: string;
    puppeteerPath: string;
    platform: NodeJS.Platform;
    env: NodeJS.ProcessEnv;
    exists?: (file: string) => boolean;
}): { candidate: ChromiumCandidate | null; tried: string[] } {
    const exists = options.exists ?? existsSync;
    if (options.configuredPath) {
        return { candidate: { path: options.configuredPath, source: 'PUPPETEER_EXECUTABLE_PATH' }, tried: [options.configuredPath] };
    }
    const tried = [options.puppeteerPath];
    if (options.puppeteerPath && exists(options.puppeteerPath)) {
        return { candidate: { path: options.puppeteerPath, source: 'puppeteer download' }, tried };
    }
    for (const file of installedBrowserPaths(options.platform, options.env)) {
        tried.push(file);
        if (exists(file)) return { candidate: { path: file, source: 'installed browser' }, tried };
    }
    return { candidate: null, tried };
}

/** Whether to start without the sandbox: always / never, or (auto) when running as root on Linux. */
export function startWithoutSandbox(setting: NoSandboxSetting, platform: NodeJS.Platform, uid: number | undefined): boolean {
    if (setting !== 'auto') return setting;
    return platform === 'linux' && uid === 0;
}

export type LaunchFailureKind = 'not-found' | 'missing-library' | 'sandbox' | 'permission' | 'crashpad' | 'timeout' | 'unknown';

export interface LaunchFailure {
    kind: LaunchFailureKind;
    /** Short cause, safe to show users (no paths). */
    summary: string;
    /** What to do, for the server log. */
    fix: string;
}

const README = 'README "PDF generation › Installing Chromium"';

/**
 * Reads Chromium's launch error and says what is most likely wrong and how to fix it. `configured`: the path came from
 * PUPPETEER_EXECUTABLE_PATH, so a missing browser means that setting is wrong.
 */
export function explainLaunchFailure(message: string, platform: NodeJS.Platform, configured = false): LaunchFailure {
    const library = /error while loading shared libraries: ([^\s:]+)/i.exec(message)?.[1];
    if (library) {
        return {
            kind: 'missing-library',
            summary: `a system library Chrome needs is missing (${library})`,
            fix: `Install Chrome's system libraries (the apt-get command in the ${README}), then restart the API.`,
        };
    }
    if (/no usable sandbox|without --no-sandbox|setuid sandbox|namespace/i.test(message)) {
        return {
            kind: 'sandbox',
            summary: "Chrome's sandbox can't start on this server",
            fix: 'Set PDF_CHROMIUM_NO_SANDBOX=true in backend-crm/.env and restart the API (or allow user namespaces for Chrome).',
        };
    }
    if (/EACCES|permission denied/i.test(message)) {
        return {
            kind: 'permission',
            summary: 'the API is not allowed to run Chrome',
            fix: 'Make the Chrome executable readable and executable by the user the API runs as (chmod +x, or install it as that user).',
        };
    }
    if (/could not find|browser was not found|ENOENT|no such file/i.test(message)) {
        if (configured) {
            return {
                kind: 'not-found',
                summary: 'PUPPETEER_EXECUTABLE_PATH points to a browser that does not exist',
                fix: 'Correct PUPPETEER_EXECUTABLE_PATH in backend-crm/.env (or remove it to use the downloaded or installed Chrome), then restart the API.',
            };
        }
        return {
            kind: 'not-found',
            summary: 'Chrome is not installed on the server',
            fix:
                platform === 'win32'
                    ? `Run "npx puppeteer browsers install chrome" in backend-crm as the user the API runs as, or install Google Chrome and set PUPPETEER_EXECUTABLE_PATH (see the ${README}).`
                    : `Run "npx puppeteer browsers install chrome" in backend-crm as the user the API runs as, or install Google Chrome / Chromium and set PUPPETEER_EXECUTABLE_PATH (see the ${README}).`,
        };
    }
    if (/crashpad/i.test(message)) {
        return {
            kind: 'crashpad',
            summary: "Chrome can't write its profile or crash folder",
            fix: 'Give the user the API runs as a writable HOME (or set XDG_CONFIG_HOME and XDG_CACHE_HOME to writable folders).',
        };
    }
    if (/timed? ?out/i.test(message)) {
        return {
            kind: 'timeout',
            summary: 'Chrome took too long to start',
            fix: 'Check free memory (Chrome needs about 512 MB) and CPU on the server, then try again.',
        };
    }
    return {
        kind: 'unknown',
        summary: 'Chrome exited while starting',
        fix: `Run the browser path from the log with --headless --dump-dom about:blank as the API's user to see why, and check the ${README}.`,
    };
}
