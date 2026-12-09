import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * PDF golden render corpus (CRM-365; src/modules/pdf/golden/golden.ts):
 *
 *   npm run pdf:golden                 compare the renders with golden/expected.json and list what changed
 *   npm run pdf:golden -- --dump DIR   write every rendered output to DIR (one .html per pdf body / editor canvas,
 *                                      one .json with the header, footer and page setup), to diff two commits
 *   npm run pdf:golden -- --update     accept the current renders as expected (after reviewing a dump diff)
 *
 * Runs without a database. Needs the same env as the tests (DATABASE_URL and JWT_SECRET may be dummies).
 */

async function main(): Promise<void> {
    const { diffGolden, EXPECTED_FILE, goldenHashes, readExpected, renderGoldenOutputs } = await import('../src/modules/pdf/golden/golden.js');
    const args = process.argv.slice(2);
    const outputs = renderGoldenOutputs();
    const hashes = goldenHashes(outputs);

    const dumpAt = args.indexOf('--dump');
    if (dumpAt >= 0) {
        const dir = path.resolve(args[dumpAt + 1] ?? 'pdf-golden-dump');
        for (const { key, output } of outputs) {
            const file = path.join(dir, ...key.split('/').map((part) => part.replace(/[^a-zA-Z0-9._-]/g, '_')));
            mkdirSync(path.dirname(file), { recursive: true });
            if (key.endsWith('/pdf')) {
                const { html, ...rest } = output as { html: string };
                writeFileSync(`${file}.html`, html);
                writeFileSync(`${file}.json`, `${JSON.stringify(rest, null, 2)}\n`);
            } else {
                const { body, ...rest } = output as { body: string };
                writeFileSync(`${file}.html`, body);
                writeFileSync(`${file}.json`, `${JSON.stringify(rest, null, 2)}\n`);
            }
        }
        console.log(`Wrote ${outputs.length} renders to ${dir}`);
    }

    if (args.includes('--update')) {
        const sorted = Object.fromEntries(Object.entries(hashes).sort(([a], [b]) => a.localeCompare(b)));
        writeFileSync(EXPECTED_FILE, `${JSON.stringify(sorted, null, 2)}\n`);
        console.log(`Recorded ${outputs.length} renders in ${path.relative(process.cwd(), EXPECTED_FILE)}`);
        return;
    }

    const { changed, missing, extra } = diffGolden(hashes, readExpected());
    for (const k of changed) console.log(`changed  ${k}`);
    for (const k of missing) console.log(`missing  ${k}`);
    for (const k of extra) console.log(`new      ${k}`);
    const total = changed.length + missing.length + extra.length;
    console.log(total === 0 ? `All ${outputs.length} renders match.` : `${total} of ${outputs.length} renders differ.`);
    if (total > 0) process.exitCode = 1;
}

main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
});
