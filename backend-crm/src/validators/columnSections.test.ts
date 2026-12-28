/**
 * Modify Columns lists every column of a table, shown or not (CRM-734). Runs the frontend's framework-free section
 * builder (frontend-crm/src/components/common/DataTable/columnSections.ts).
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';

const CORE = path.resolve(import.meta.dirname, '../../../frontend-crm/src/components/common/DataTable/columnSections.ts');
const skip = existsSync(CORE) ? false : `columnSections.ts not found at ${CORE}`;

interface Column {
    id: string;
    label: string;
    group?: string;
    groupOrder?: number;
    defaultHidden?: boolean;
}
interface Section {
    key: string;
    label: string;
    kind: 'pinned' | 'order' | 'group';
    columns: Column[];
}

const COLUMNS: Column[] = [
    { id: 'assignedTo', label: 'ASSIGNED TO', group: 'Basic', groupOrder: 5 },
    { id: 'code', label: 'OPP NUMBER' },
    { id: 'products', label: 'PRODUCTS', defaultHidden: true },
    { id: 'organizationName', label: 'ORGANIZATION NAME', group: 'Basic', groupOrder: 0 },
    { id: 'remarks', label: 'REMARKS', group: 'Basic', groupOrder: 9, defaultHidden: true },
    { id: 'actual', label: 'ACTUAL (BEFORE TAX)', group: 'Line Items', groupOrder: 10_000 },
];

describe('Modify Columns sections', { skip }, async () => {
    if (skip) return;
    const { buildColumnSections } = (await import(pathToFileURL(CORE).href)) as {
        buildColumnSections: (columns: Column[], visible: ReadonlySet<string>, pinnedIds: readonly string[]) => Section[];
    };
    const summary = (sections: Section[]) => sections.map((s) => [s.label, s.columns.map((c) => c.id)]);
    const groupIds = (sections: Section[]) => sections.filter((s) => s.kind === 'group').flatMap((s) => s.columns.map((c) => c.id));

    it('groups form fields by tab in form order, and the other columns under More Columns', () => {
        const visible = new Set(['assignedTo', 'code', 'organizationName', 'actual']);
        assert.deepEqual(summary(buildColumnSections(COLUMNS, visible, [])), [
            ['Display Columns', ['assignedTo', 'code', 'organizationName', 'actual']],
            ['Basic', ['organizationName', 'assignedTo', 'remarks']],
            ['Line Items', ['actual']],
            ['More Columns', ['code', 'products']],
        ]);
    });

    it('keeps every column in the list whatever is shown or pinned', () => {
        const all = COLUMNS.map((c) => c.id).sort();
        for (const [visible, pinned] of [
            [[], []],
            [['code'], []],
            [all, []],
            [['code', 'assignedTo'], ['assignedTo']],
        ]) {
            assert.deepEqual(groupIds(buildColumnSections(COLUMNS, new Set(visible), pinned!)).sort(), all);
        }
    });
});
