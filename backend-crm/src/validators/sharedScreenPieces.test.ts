/**
 * Admin screens share their pieces (docs/system-design.md §8.70). A read that failed is shown by `LoadErrorAlert` (nothing
 * on screen) or `RefreshWarningAlert` (the page keeps what it loaded), both in
 * frontend-crm/src/components/settings/LoadErrorAlert.tsx: one look, one "Try again" button that waits while the retry
 * runs. CRM-772 replaced 28 hand-written copies of them; this test keeps a new one from being written.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const SETTINGS = path.resolve(import.meta.dirname, '../../../frontend-crm/src/components/settings');
const SHARED = 'LoadErrorAlert.tsx';
const skip = existsSync(path.join(SETTINGS, SHARED)) ? false : `frontend-crm/src/components/settings/${SHARED} not found`;

/** A button whose whole label is "Try again", written out in a screen. */
const HAND_WRITTEN_RETRY = />\s*Try again\s*<\/Button>/;

function screens(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return screens(full);
        return entry.name.endsWith('.tsx') ? [full] : [];
    });
}

describe('admin screens use the shared load error alerts', { skip }, () => {
    it('finds the admin screens', () => {
        assert.ok(screens(SETTINGS).length > 100, 'the settings folder moved: point this test at it');
    });

    it('the shared file is where the Try again button is written', () => {
        assert.match(readFileSync(path.join(SETTINGS, SHARED), 'utf8'), HAND_WRITTEN_RETRY);
    });

    it('no admin screen writes its own Try again alert', () => {
        const copies = screens(SETTINGS)
            .filter((file) => path.basename(file) !== SHARED && HAND_WRITTEN_RETRY.test(readFileSync(file, 'utf8')))
            .map((file) => path.relative(SETTINGS, file));
        assert.deepEqual(
            copies,
            [],
            `These screens write a "Try again" button by hand. Use LoadErrorAlert (nothing could be loaded) or RefreshWarningAlert ` +
                `(the page keeps what it loaded) from @/components/settings/LoadErrorAlert instead: ${copies.join(', ')}`,
        );
    });
});
