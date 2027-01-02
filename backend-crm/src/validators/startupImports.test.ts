/**
 * What the API and the standalone worker load when they start (CRM-769). Every file `app.ts` (or `jobs/worker.ts`)
 * reaches through plain `import … from` statements is loaded, with its packages, before the first request, and stays
 * in memory for good. The packages below are large and
 * only some requests need them (a PDF, a ZIP export, an Excel file), so they are loaded by the first request that does:
 * `const { PDFDocument } = await import('pdf-lib')`. Measured on the built API at rest: 9 MB less heap, 13 MB less
 * memory in all (of about 300), and nothing of them is read from disk at start-up.
 *
 * This test walks the plain imports from both entry files and fails, with the chain of imports, when one of them is
 * loaded at start-up again. To fix a failure: import the package inside the async function that uses it, and keep
 * `import type { … }` for its types (with `verbatimModuleSyntax`, `import { type X }` still loads the package).
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const SRC = path.resolve(import.meta.dirname, '..');
/** The API, and the worker that runs beside it when RUN_WORKERS=false. */
const ENTRIES = ['app.ts', 'jobs/worker.ts'];

/** Packages a quiet API never needs: loaded on first use. */
const ON_DEMAND = ['puppeteer', 'pdf-lib', 'sharp', '@zip.js/zip.js', 'exceljs'];

const IMPORT_STATEMENT = /(?:^|\n)[ \t]*(?:import|export)\s+(type\s+)?(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/g;

/** The modules a source text loads with plain import / export statements (`import type` loads nothing). */
function loadedSpecifiers(source: string): string[] {
    const specifiers = new Set<string>();
    for (const [, typeKeyword, specifier] of source.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(IMPORT_STATEMENT)) {
        if (!typeKeyword) specifiers.add(specifier);
    }
    return [...specifiers];
}

/** `./x.js` in a source file is `./x.ts` on disk. */
function resolveLocal(from: string, specifier: string): string | null {
    const target = path.resolve(path.dirname(from), specifier);
    for (const candidate of [target.replace(/\.js$/, '.ts'), target, `${target}.ts`, path.join(target, 'index.ts')]) {
        if (existsSync(candidate) && candidate.endsWith('.ts')) return candidate;
    }
    return null;
}

const packageName = (specifier: string) => (specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0]);

/** Every file reached from `entry`, with the file that first imported it, and the packages loaded with who loads them. */
function walk(entry: string) {
    const importedBy = new Map<string, string | null>([[entry, null]]);
    const packages = new Map<string, string>();
    const queue = [entry];
    for (let file = queue.shift(); file; file = queue.shift()) {
        for (const specifier of loadedSpecifiers(readFileSync(file, 'utf8'))) {
            if (specifier.startsWith('.')) {
                const target = resolveLocal(file, specifier);
                if (target && !importedBy.has(target)) {
                    importedBy.set(target, file);
                    queue.push(target);
                }
            } else if (!specifier.startsWith('node:') && !packages.has(packageName(specifier))) {
                packages.set(packageName(specifier), file);
            }
        }
    }
    const chain = (file: string): string => {
        const steps: string[] = [];
        for (let at: string | null | undefined = file; at; at = importedBy.get(at)) steps.push(path.relative(SRC, at).replaceAll(path.sep, '/'));
        return steps.reverse().join(' > ');
    };
    return { files: importedBy.size, packages, chain };
}

describe('what the API and the worker load at start-up', () => {
    for (const entry of ENTRIES) {
        const graph = walk(path.join(SRC, entry));

        it(`walks ${entry} (a broken walk would pass everything)`, () => {
            assert.ok(graph.files > 300, `only ${graph.files} files reached from ${entry}`);
            for (const always of ['zod', '@prisma/client', 'ioredis', 'bullmq']) assert.ok(graph.packages.has(always), `${always} not found from ${entry}`);
        });

        for (const name of ON_DEMAND) {
            it(`${entry} does not load ${name}`, () => {
                const loader = graph.packages.get(name);
                assert.equal(loader, undefined, loader ? `${name} is loaded at start-up through: ${graph.chain(loader)}. Import it inside the function that uses it.` : '');
            });
        }
    }

    it('reads import statements the way the compiler does', () => {
        assert.deepEqual(loadedSpecifiers(`import type { Browser } from 'puppeteer';\nimport { x } from './x.js';\n/* import y from 'sharp'; */`), ['./x.js']);
        // With verbatimModuleSyntax a statement that names only types still loads the module.
        assert.deepEqual(loadedSpecifiers(`import { type PDFDocument } from 'pdf-lib';`), ['pdf-lib']);
        assert.deepEqual(loadedSpecifiers(`export * from './a.js';\nimport './b.js';\nconst c = await import('sharp');`), ['./a.js', './b.js']);
    });
});
