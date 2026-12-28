/**
 * File names (CRM-705): two files or folders of either app whose names differ only in capitals (`ReportChart.tsx` and
 * `reportChart.ts`) are one name to Windows, so an import of one finds the other and the production build fails there
 * while it passes on Linux. The extension doesn't count: imports leave it out.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const REPO = path.resolve(import.meta.dirname, '../../..');
const MODULE_EXTENSION = /(\.d)?\.(ts|tsx|mts|js|jsx|mjs|cjs|json|css)$/;

/** Pairs of names in one folder that differ only in capitals once the extension is left out. */
function clashingNames(names: readonly string[]): [string, string][] {
    const seen = new Map<string, string>();
    const clashes: [string, string][] = [];
    for (const name of names) {
        const imported = name.replace(MODULE_EXTENSION, '');
        const key = imported.toLowerCase();
        const other = seen.get(key);
        if (other === undefined) seen.set(key, name);
        else if (other.replace(MODULE_EXTENSION, '') !== imported) clashes.push([other, name]);
    }
    return clashes;
}

function clashesUnder(folder: string): string[] {
    const entries = readdirSync(folder, { withFileTypes: true });
    return [
        ...clashingNames(entries.map((entry) => entry.name)).map(([a, b]) => `${path.relative(REPO, folder)}: ${a} / ${b}`),
        ...entries.filter((entry) => entry.isDirectory()).flatMap((entry) => clashesUnder(path.join(folder, entry.name))),
    ];
}

describe('file names', () => {
    it('finds names that differ only in capitals, whatever their extension', () => {
        assert.deepEqual(clashingNames(['ReportChart.tsx', 'reportChart.ts', 'report.chart.ts']), [['ReportChart.tsx', 'reportChart.ts']]);
        assert.deepEqual(clashingNames(['cityMaster.ts', 'cityMaster.json', 'cities.ts']), []);
    });

    for (const app of ['frontend-crm/src', 'backend-crm/src']) {
        const folder = path.join(REPO, app);
        it(`${app} has no two names that differ only in capitals`, { skip: existsSync(folder) ? false : `${app} not found` }, () => {
            assert.deepEqual(clashesUnder(folder), []);
        });
    }
});
