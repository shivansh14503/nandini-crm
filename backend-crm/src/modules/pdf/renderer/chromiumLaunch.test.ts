import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { explainLaunchFailure, installedBrowserPaths, resolveChromium, startWithoutSandbox } from './chromiumLaunch.js';

describe('resolveChromium', () => {
    const linux = { platform: 'linux' as const, env: {}, puppeteerPath: '/home/crm/.cache/puppeteer/chrome/linux/chrome' };

    it('uses PUPPETEER_EXECUTABLE_PATH as given, even when missing', () => {
        const { candidate } = resolveChromium({ ...linux, configuredPath: '/opt/chrome', exists: () => false });
        assert.deepEqual(candidate, { path: '/opt/chrome', source: 'PUPPETEER_EXECUTABLE_PATH' });
    });

    it("prefers Puppeteer's download when it is on disk", () => {
        const { candidate } = resolveChromium({ ...linux, exists: (file) => file === linux.puppeteerPath || file === '/usr/bin/chromium' });
        assert.equal(candidate?.source, 'puppeteer download');
    });

    it('falls back to an installed browser and lists what it tried', () => {
        const { candidate, tried } = resolveChromium({ ...linux, exists: (file) => file === '/usr/bin/chromium' });
        assert.deepEqual(candidate, { path: '/usr/bin/chromium', source: 'installed browser' });
        assert.deepEqual(tried, [linux.puppeteerPath, '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium']);
    });

    it('returns no candidate when nothing is installed', () => {
        const { candidate, tried } = resolveChromium({ ...linux, exists: () => false });
        assert.equal(candidate, null);
        assert.equal(tried.at(-1), '/snap/bin/chromium');
    });

    it('finds Chrome then Edge under Program Files on Windows', () => {
        const paths = installedBrowserPaths('win32', { PROGRAMFILES: 'C:\\Program Files' });
        assert.deepEqual(paths, ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe']);
    });
});

describe('startWithoutSandbox', () => {
    it('follows true / false as set', () => {
        assert.equal(startWithoutSandbox(true, 'win32', undefined), true);
        assert.equal(startWithoutSandbox(false, 'linux', 0), false);
    });

    it('auto turns the sandbox off only for root on Linux', () => {
        assert.equal(startWithoutSandbox('auto', 'linux', 0), true);
        assert.equal(startWithoutSandbox('auto', 'linux', 1000), false);
        assert.equal(startWithoutSandbox('auto', 'win32', undefined), false);
    });
});

describe('explainLaunchFailure', () => {
    it('names a missing shared library', () => {
        const failure = explainLaunchFailure(
            'Failed to launch the browser process!\n/home/crm/chrome: error while loading shared libraries: libnss3.so: cannot open shared object file',
            'linux',
        );
        assert.equal(failure.kind, 'missing-library');
        assert.match(failure.summary, /libnss3\.so/);
    });

    it('spots the sandbox', () => {
        assert.equal(explainLaunchFailure('No usable sandbox! Update your kernel', 'linux').kind, 'sandbox');
        assert.equal(explainLaunchFailure('Running as root without --no-sandbox is not supported', 'linux').kind, 'sandbox');
    });

    it('spots a missing browser', () => {
        assert.equal(explainLaunchFailure('Could not find Chrome (ver. 140). This can occur if…', 'linux').kind, 'not-found');
        assert.equal(explainLaunchFailure('Browser was not found at the configured executablePath (C:\\x.exe)', 'win32').kind, 'not-found');
    });

    it('blames PUPPETEER_EXECUTABLE_PATH when it points nowhere', () => {
        assert.match(explainLaunchFailure('Browser was not found at the configured executablePath (/x)', 'linux', true).summary, /PUPPETEER_EXECUTABLE_PATH/);
    });

    it('spots permissions, crashpad and timeouts', () => {
        assert.equal(explainLaunchFailure('spawn /opt/chrome EACCES', 'linux').kind, 'permission');
        assert.equal(explainLaunchFailure('chrome_crashpad_handler: --database is required', 'linux').kind, 'crashpad');
        assert.equal(explainLaunchFailure('Timed out after 30000 ms while waiting for the WS endpoint', 'linux').kind, 'timeout');
    });

    it('keeps paths out of the user-facing summary', () => {
        assert.doesNotMatch(explainLaunchFailure('something odd at /opt/chrome', 'linux').summary, /\/opt/);
    });
});
