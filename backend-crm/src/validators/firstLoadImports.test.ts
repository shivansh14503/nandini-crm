/**
 * What a page loads before it works (CRM-760, performance audit E1). The bundler puts every file a page reaches through
 * plain `import … from` statements into the scripts the page needs up front; only a dynamic `import()` (`lazyOnOpen`,
 * `lazyCode`, `next/dynamic`) is fetched later. One plain import of a drawer, a form or an index file that re-exports
 * them used to add 1.5 MB to every list. This test walks those plain imports and fails, with the chain of imports
 * that does it, when a page reaches code that must wait until it is opened.
 *
 * To fix a failure: load the piece on demand (`lazyOnOpen` for a drawer or dialog), or import the one thing needed
 * from its own file instead of from an index file that brings the rest along. See docs/system-design.md §8.1a.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const SRC = path.resolve(import.meta.dirname, '../../../frontend-crm/src');
const skip = existsSync(SRC) ? false : 'frontend-crm/src not found';

/** Modules whose records have a list, a drawer and a form of their own. */
const RECORD_MODULES = [
    'leads',
    'contacts',
    'organizations',
    'opportunities',
    'quotations',
    'tickets',
    'activities',
    'products',
    'contracts',
    'referrals',
    'documents',
    'development-projects',
    'sub-opportunities',
];
/** Pages people land on and scan, where nothing is being typed yet: the lists, global search, the dashboard, Reports. */
const LIGHT_PAGES = [...RECORD_MODULES, 'search', 'dashboard', 'reports'].map((route) => `app/${route}/page.tsx`);

const IMPORT_STATEMENT = /(?:^|\n)[ \t]*(?:import|export)\s+(type\s+)?(?:([^'";]*?)\s+from\s+)?['"]([^'"]+)['"]/g;
const EXTENSIONS = ['.ts', '.tsx', '/index.ts', '/index.tsx', '.json', '.css', ''];

/** `import { type A, type B } from 'x'` names only types: the compiler drops the whole statement. */
function namesOnlyTypes(clause: string | undefined): boolean {
    const braces = clause?.trim().match(/^\{([^}]*)\}$/);
    if (!braces) return false;
    const names = braces[1].split(',').map((name) => name.trim()).filter(Boolean);
    return names.length > 0 && names.every((name) => name.startsWith('type '));
}

/** The modules a source text imports with plain import / export statements, type-only ones left out. */
function importedSpecifiers(source: string): string[] {
    const specifiers = new Set<string>();
    for (const match of source.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(IMPORT_STATEMENT)) {
        const [, typeKeyword, clause, specifier] = match;
        if (!typeKeyword && !namesOnlyTypes(clause)) specifiers.add(specifier);
    }
    return [...specifiers];
}

const isFile = (file: string) => existsSync(file) && statSync(file).isFile();

/** A file of the app (path under `src`, forward slashes), `pkg:<name>` for a package, or null when it isn't found. */
function resolveImport(specifier: string, from: string): string | null {
    let base: string;
    if (specifier.startsWith('@/')) base = path.join(SRC, specifier.slice(2));
    else if (specifier.startsWith('.')) base = path.resolve(path.dirname(path.join(SRC, from)), specifier);
    else return `pkg:${specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/')}`;
    for (const extension of EXTENSIONS) {
        if (isFile(base + extension)) return path.relative(SRC, base + extension).split(path.sep).join('/');
    }
    return null;
}

const importsOf = new Map<string, string[]>();
function plainImports(file: string): string[] {
    let found = importsOf.get(file);
    if (!found) {
        found = /\.tsx?$/.test(file)
            ? importedSpecifiers(readFileSync(path.join(SRC, file), 'utf8'))
                  .map((specifier) => resolveImport(specifier, file))
                  .filter((resolved): resolved is string => resolved !== null)
            : [];
        importsOf.set(file, found);
    }
    return found;
}

/** Everything reached from `entries` through plain imports, each with the file that first imported it. */
function reachedFrom(entries: readonly string[]): Map<string, string | null> {
    const importedBy = new Map<string, string | null>(entries.map((entry) => [entry, null]));
    const queue = [...entries];
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
        if (file.startsWith('pkg:')) continue;
        for (const imported of plainImports(file)) {
            if (importedBy.has(imported)) continue;
            importedBy.set(imported, file);
            queue.push(imported);
        }
    }
    return importedBy;
}

/** "a.tsx imports b.ts imports c.tsx", from the page down to `target`. */
function chainTo(target: string, importedBy: Map<string, string | null>): string {
    const chain: string[] = [];
    for (let file: string | null | undefined = target; file; file = importedBy.get(file)) chain.unshift(file);
    return chain.join('\n      imports ');
}

/** A page with the layouts above it: what Next.js loads for that route. */
function routeEntries(page: string): string[] {
    const entries = [page];
    for (let folder = path.posix.dirname(page); folder !== '.'; folder = path.posix.dirname(folder)) {
        if (isFile(path.join(SRC, folder, 'layout.tsx'))) entries.push(`${folder}/layout.tsx`);
    }
    return entries;
}

function filesUnder(folder: string, wanted: (file: string) => boolean): string[] {
    if (!existsSync(path.join(SRC, folder))) return [];
    return readdirSync(path.join(SRC, folder), { withFileTypes: true }).flatMap((entry) => {
        const file = `${folder}/${entry.name}`;
        if (entry.isDirectory()) return filesUnder(file, wanted);
        return wanted(file) ? [file] : [];
    });
}

/** The first `limit` reached files (or packages) that `unwanted` names, each with its chain of imports. */
function unwantedReached(entries: readonly string[], unwanted: (file: string) => boolean, limit = 3): string[] {
    const importedBy = reachedFrom(entries);
    return [...importedBy.keys()]
        .filter(unwanted)
        .slice(0, limit)
        .map((file) => chainTo(file, importedBy));
}

const IN_RECORD_MODULE = new RegExp(`^components/(${RECORD_MODULES.join('|')})/`);
const isRecordDrawer = (file: string) => IN_RECORD_MODULE.test(file) && /^components\/[^/]+\/\w+DetailDrawer\.tsx$/.test(file);
const isRecordForm = (file: string) => IN_RECORD_MODULE.test(file) && /^components\/[^/]+\/\w+Form\.tsx$/.test(file);
const isTextEditor = (file: string) => file.startsWith('pkg:@tiptap/');
/** Code that only a form being filled needs. */
const FORM_ONLY = new Set([
    'components/forms/index.ts',
    'components/forms/rhf/index.ts',
    'data/addressMaster.ts',
    'components/common/bulk-update/BulkUpdateDialog.tsx',
    'components/common/import/DataImportWizard.tsx',
    'components/common/Drawer/RelatedRecordsTableView.tsx',
]);

describe('reading imports', () => {
    it('keeps plain imports and re-exports, and leaves out what the compiler drops or fetches later', () => {
        const source = [
            `import React, { useState } from 'react';`,
            `import {`,
            `    A,`,
            `    type B,`,
            `} from './a';`,
            `import type { C } from './types-only';`,
            `import { type D, type E } from './inline-types-only';`,
            `export * from './re-exported';`,
            `export type { F } from './exported-types-only';`,
            `import './side-effect.css';`,
            `const Later = lazyOnOpen(() => import('./later').then((m) => m.Later));`,
            `/**`,
            ` * import { Doc } from './in-a-comment';`,
            ` */`,
        ].join('\n');
        assert.deepEqual(importedSpecifiers(source), ['react', './a', './re-exported', './side-effect.css']);
    });
});

describe('what a page loads before it works (CRM-760)', { skip }, () => {
    const pages = filesUnder('app', (file) => file.endsWith('/page.tsx'));

    it('finds the pages and the pieces it guards', () => {
        assert.ok(pages.length > 100, `only ${pages.length} pages found under app/`);
        for (const page of LIGHT_PAGES) assert.ok(pages.includes(page), `${page} not found`);
        for (const file of FORM_ONLY) assert.ok(isFile(path.join(SRC, file)), `${file} not found: update FORM_ONLY`);
        assert.ok(filesUnder('components', isRecordDrawer).length >= RECORD_MODULES.length, 'record drawers not found');
        assert.ok(filesUnder('components', isRecordForm).length >= RECORD_MODULES.length - 2, 'record forms not found');
    });

    for (const page of LIGHT_PAGES) {
        it(`${page} waits for its drawers, forms and dialogs until they are opened`, () => {
            const reached = unwantedReached(routeEntries(page), (file) => isRecordDrawer(file) || isRecordForm(file) || isTextEditor(file) || FORM_ONLY.has(file));
            assert.deepEqual(reached, [], `${page} would load this with the page:\n\n      ${reached.join('\n\n      ')}\n`);
        });
    }

    it('no page but the PDF template builder loads the text editor up front', () => {
        const withEditor = pages
            .filter((page) => !page.startsWith('app/admin/pdf-templates/'))
            .flatMap((page) => unwantedReached(routeEntries(page), isTextEditor, 1));
        assert.deepEqual(withEditor, [], `The text editor (TipTap) would load with:\n\n      ${withEditor.join('\n\n      ')}\n`);
    });

    it('a record drawer brings no record form and no related lists table with it', () => {
        for (const drawer of filesUnder('components', isRecordDrawer)) {
            const reached = unwantedReached([drawer], (file) => isRecordForm(file) || file === 'components/forms/rhf/index.ts' || file === 'components/common/Drawer/RelatedRecordsTableView.tsx');
            assert.deepEqual(reached, [], `${drawer} would bring this with it:\n\n      ${reached.join('\n\n      ')}\n`);
        }
    });

    it('record drawers are always loaded on demand', () => {
        const plainImporters = filesUnder('', (file) => /\.tsx?$/.test(file))
            .filter((file) => plainImports(file).some(isRecordDrawer))
            .sort();
        assert.deepEqual(plainImporters, [], 'Import a record drawer with lazyOnOpen (components/common/lazyOnOpen.tsx), not with a plain import');
    });
});
