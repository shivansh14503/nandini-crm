import { BANDS, validateDocumentRefs, walkBlocks, type Block, type DocumentIssue, type PdfDocument, type RegistryRefs, type Section } from './schema.js';
import { blockName, sectionName } from './defaults.js';
import { paletteIdOf } from './palette.js';
import { fillCodeFields } from './codes.js';

/**
 * Preflight (CRM-421): what is wrong or doubtful in a template before it is published. Errors are what the server
 * refuses on save (unknown fields, band rules, column widths, incomplete show / hide rules); warnings print, but
 * probably not as meant. Each issue names the section or block it is about, so the builder can select it.
 */

export interface PreflightPart {
    kind: 'section' | 'block';
    id: string;
    /** Its name in the Layers panel. */
    name: string;
}

export interface PreflightIssue {
    severity: 'error' | 'warning';
    message: string;
    part?: PreflightPart;
}

/** What `validateDocumentRefs` needs, from a module's field registry. */
export function registryRefsOf(registry: {
    fields: readonly { path: string; type: string }[];
    lineItemColumns: readonly { key: string }[];
    lists: readonly { key: string; fields: readonly { key: string; type: string }[] }[];
    recordBlocks?: readonly string[];
}): RegistryRefs {
    return {
        fieldTypes: new Map(registry.fields.map((f) => [f.path, f.type])),
        ...(registry.recordBlocks ? { recordBlocks: new Set(registry.recordBlocks) } : {}),
        lineItemColumnKeys: new Set(registry.lineItemColumns.map((c) => c.key)),
        lists: new Map(registry.lists.map((list) => [list.key, new Map<string, string>(list.fields.map((f) => [f.key, f.type]))])),
    };
}

const sectionPart = (section: Section, index: number): PreflightPart => ({ kind: 'section', id: section.id, name: sectionName(section, index) });
const blockPart = (block: Block): PreflightPart => ({ kind: 'block', id: block.id, name: blockName(block) });

/** The innermost block (or else the section) an issue path such as `['body', 1, 'columns', 0, 'blocks', 2, 'props', …]` lies in. */
export function preflightPartAt(doc: PdfDocument, path: readonly (string | number)[]): PreflightPart | undefined {
    const [band, si] = path;
    if (typeof band !== 'string' || !(BANDS as readonly string[]).includes(band) || typeof si !== 'number') return undefined;
    const section = doc[band as (typeof BANDS)[number]][si];
    if (!section) return undefined;
    let part = sectionPart(section, si);
    let columns = section.columns;
    let i = 2;
    while (path[i] === 'columns' && path[i + 2] === 'blocks') {
        const block = columns[path[i + 1] as number]?.blocks[path[i + 3] as number];
        if (!block) break;
        part = blockPart(block);
        if (block.type !== 'columns' || path[i + 4] !== 'props') break;
        columns = block.props.columns;
        i += 5;
    }
    return part;
}

/** Whether a `palette:<id>` colour under `value` names a brand colour that no longer exists. */
function hasLostColour(value: unknown, known: ReadonlySet<string>): boolean {
    if (typeof value === 'string') {
        const id = paletteIdOf(value);
        return id !== undefined && !known.has(id);
    }
    if (Array.isArray(value)) return value.some((item) => hasLostColour(item, known));
    if (value && typeof value === 'object') return Object.values(value).some((item) => hasLostColour(item, known));
    return false;
}

function blockWarnings(block: Block): string[] {
    switch (block.type) {
        case 'title':
        case 'text':
            return block.props.content.content.some((p) => p.content?.length) ? [] : ['Has no text.'];
        case 'detailsList':
            return block.props.rows.length ? [] : ['Has no rows.'];
        case 'columns':
            return block.props.columns.some((c) => c.blocks.length) ? [] : ['Has no blocks in its columns.'];
        case 'lineItems': {
            const shown = block.props.columns.filter((c) => c.visible);
            const total = shown.reduce((sum, c) => sum + (c.widthPct ?? 0), 0);
            return [...(shown.length ? [] : ['Every column is switched off.']), ...(total > 100.5 ? [`Its column widths add up to ${Math.round(total)}%: more than the table.`] : [])];
        }
        case 'table': {
            const total = block.props.columns.reduce((sum, c) => sum + (c.widthPct ?? 0), 0);
            const rows = block.props.head.length + block.props.body.length + block.props.foot.length;
            return [...(rows ? [] : ['Has no rows.']), ...(total > 100.5 ? [`Its column widths add up to ${Math.round(total)}%: more than the table.`] : [])];
        }
        case 'code': {
            if (!block.props.value.trim()) return ['Has nothing to encode.'];
            const fixedText = fillCodeFields(block.props.value, () => '');
            return block.props.kind === 'code128' && !/^[\x20-\x7e]*$/.test(fixedText) ? ['A barcode takes only plain letters, digits and symbols: use a QR code for this text.'] : [];
        }
        default:
            return [];
    }
}

/**
 * The template's issues, errors first. `extra` are more errors found outside this library, by document path (the show /
 * hide rules' conditions, checked with the condition engine).
 */
export function preflight(doc: PdfDocument, refs: RegistryRefs, extra: readonly DocumentIssue[] = []): PreflightIssue[] {
    const errors = [...validateDocumentRefs(doc, refs), ...extra].map((issue): PreflightIssue => ({ severity: 'error', message: issue.message, part: preflightPartAt(doc, issue.path) }));
    const warnings: PreflightIssue[] = [];
    const warn = (message: string, part?: PreflightPart) => warnings.push({ severity: 'warning', message, part });
    const colours = new Set((doc.theme.palette ?? []).map((c) => c.id));
    const LOST = 'Uses a brand colour that was removed: it prints without that colour.';

    if (doc.body.every((section) => section.columns.every((c) => c.blocks.length === 0))) warn('The body is empty: the PDF prints only its header and footer.');
    if (doc.theme.watermark && !doc.theme.watermark.text) warn('The watermark has no text: it does not print.');
    let printsLines = false;
    for (const band of BANDS) {
        doc[band].forEach((section, si) => {
            const part = sectionPart(section, si);
            if (section.columns.every((c) => c.blocks.length === 0)) warn('Empty section: it prints only its spacing.', part);
            if (hasLostColour(section.style, colours) || section.columns.some((c) => hasLostColour(c.style, colours))) warn(LOST, part);
            walkBlocks(section.columns, [band, si], (block) => {
                for (const message of blockWarnings(block)) warn(message, blockPart(block));
                if (band !== 'body' && block.type === 'title' && block.props.bookmark) warn('Only titles in the body become PDF bookmarks: this one is left out of them.', blockPart(block));
                // The blocks inside a Columns block are walked on their own: only its look and its columns' are its own.
                if (hasLostColour(block.type === 'columns' ? [block.style, block.props.columns.map((c) => c.style)] : block, colours)) warn(LOST, blockPart(block));
                if (block.type === 'lineItems' || (block.type === 'table' && block.props.body.some((row) => row.repeat?.list === 'lineItems'))) printsLines = true;
            });
        });
    }
    if (!printsLines && refs.lists.has('lineItems')) warn('No line items table: the record’s line items are not printed.');
    return [...errors, ...warnings];
}
