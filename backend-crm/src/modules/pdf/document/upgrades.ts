/**
 * How stored PDF documents reach today's shape. Stored JSON is never rewritten by an upgrade: it is upgraded each time
 * it is read (the schema runs these before checking) and saved in the new shape on the next save. Published versions
 * keep the JSON they were published with (PdfTemplateVersion.schemaVersion), so the original is never lost.
 *
 * Two kinds of steps:
 * - block steps (`upgradeBlock`), run on every block as it is read, in documents and in saved library items (which carry
 *   no version). Each recognises the older shape it changes, so running it on a block already in the new shape
 *   changes nothing;
 * - document steps (DOCUMENT_UPGRADES), run once each, in order, from the stored `version` (1 when missing) up to
 *   DOCUMENT_VERSION.
 *
 * To change the document shape: add a block step (when old blocks can be recognised) and / or a document step, bump
 * DOCUMENT_VERSION, add tests in document.test.ts, and keep the golden renders (npm run pdf:golden) unchanged.
 */

/** The document shape this code writes (see DOCUMENT_UPGRADES). */
export const DOCUMENT_VERSION = 4;

// ─── CRM-111 line items and totals (before document versions) ──────────────────

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Line items changed in Jira CRM-111: Unit Price (`amount`) became Rate, Total (`total`) became Taxable Amount, Gross
 * Amount was added, and Sale Price / Tax Amount were removed. A template saved before keeps its layout: the renamed
 * columns move to their new keys (a label still at the old default takes the new one), the removed ones go, and a
 * hidden Gross Amount column is added after Rate.
 */
const RENAMED_LINE_ITEM_COLUMNS: Record<string, { key: string; from: string; to: string }> = {
    amount: { key: 'rate', from: 'Unit Price', to: 'Rate' },
    total: { key: 'taxableAmount', from: 'Total', to: 'Taxable Amount' },
};
const REMOVED_LINE_ITEM_COLUMNS = new Set(['salePrice', 'taxAmount']);
/** Default labels that changed with CRM-111, on columns whose key stayed. */
const RELABELLED_LINE_ITEM_COLUMNS: Record<string, { from: string; to: string }> = { taxRate: { from: 'Tax', to: 'GST' } };

export function upgradeLineItemColumns(value: unknown): unknown {
    if (!Array.isArray(value)) return value;
    const legacy = value.some((col) => isObject(col) && typeof col.key === 'string' && (col.key in RENAMED_LINE_ITEM_COLUMNS || REMOVED_LINE_ITEM_COLUMNS.has(col.key)));
    if (!legacy) return value;
    const columns: unknown[] = [];
    for (const col of value) {
        if (!isObject(col) || typeof col.key !== 'string') {
            columns.push(col);
            continue;
        }
        if (REMOVED_LINE_ITEM_COLUMNS.has(col.key)) continue;
        const renamed = RENAMED_LINE_ITEM_COLUMNS[col.key];
        const relabelled = RELABELLED_LINE_ITEM_COLUMNS[col.key];
        const change = renamed ?? relabelled;
        const label = change && col.label === change.from ? change.to : col.label;
        columns.push({ ...col, key: renamed?.key ?? col.key, label });
        if (renamed?.key === 'rate' && !value.some((c) => isObject(c) && c.key === 'grossAmount')) {
            columns.push({ key: 'grossAmount', label: 'Gross Amount', visible: false, align: 'right', widthPct: 12 });
        }
    }
    return columns;
}

/** Totals default labels that changed with CRM-111 (a label an admin changed stays). */
const RELABELLED_TOTAL_ROWS: Record<string, { from: readonly string[]; to: string }> = {
    subtotal: { from: ['Subtotal', 'Taxable Amount'], to: 'Total Taxable Amount' },
    totalTax: { from: ['Tax'], to: 'GST' },
    lumpSumDiscount: { from: ['Lump-sum Discount'], to: 'Lump Sum Discount' },
};

/**
 * The totals rows in the order of the line items' Summary Breakdown (Jira CRM-111): Total Taxable Amount, Lump Sum
 * Discount, Actual (Before Tax), the GST rows (`taxes`: one `Add: IGST` row, or `Add: CGST` and
 * `Add: SGST`, combined over every rate), Round Off and Grand Total. Gross Amount, Discount and the GST total stay available, hidden.
 */
export const SUMMARY_TOTAL_ROWS = [
    { key: 'totalAmount', label: 'Gross Amount', visible: false, hideIfZero: false },
    { key: 'totalDiscount', label: 'Discount', visible: false, hideIfZero: true },
    { key: 'subtotal', label: 'Total Taxable Amount', visible: true, hideIfZero: false },
    { key: 'lumpSumDiscount', label: 'Lump Sum Discount', visible: true, hideIfZero: true },
    { key: 'actualBeforeTax', label: 'Actual (Before Tax)', visible: true, hideIfZero: false },
    { key: 'taxes', label: 'GST (a row per rate)', visible: true, hideIfZero: true },
    { key: 'totalTax', label: 'GST', visible: false, hideIfZero: false },
    { key: 'roundOffAmount', label: 'Round Off', visible: true, hideIfZero: true },
    { key: 'grandTotal', label: 'Grand Total', visible: true, hideIfZero: false },
] as const;

const relabelTotalRow = (row: Record<string, unknown>): Record<string, unknown> => {
    const change = typeof row.key === 'string' ? RELABELLED_TOTAL_ROWS[row.key] : undefined;
    return change && typeof row.label === 'string' && change.from.includes(row.label) ? { ...row, label: change.to } : row;
};

/**
 * Totals rows saved before the Summary Breakdown (no `taxes` row) take its order: an admin's labels and choices stay,
 * Actual (Before Tax), the GST rows and Round Off are added, the GST rows show where the GST total was (which is then
 * hidden), and Gross Amount and Discount are hidden (they are on the lines). Old default labels are renamed.
 */
export function upgradeTotalRows(value: unknown): unknown {
    if (!Array.isArray(value)) return value;
    const rows = value.map((row) => (isObject(row) ? relabelTotalRow(row) : row));
    if (rows.some((row) => isObject(row) && row.key === 'taxes')) return rows;
    const saved = new Map(rows.filter(isObject).map((row) => [row.key, row]));
    return SUMMARY_TOTAL_ROWS.map((row) => {
        const stored = saved.get(row.key);
        if (row.key === 'taxes') return { ...row, visible: isObject(saved.get('totalTax')) ? saved.get('totalTax')?.visible !== false : true };
        if (!stored) return { ...row };
        if (row.key === 'totalAmount' || row.key === 'totalDiscount' || row.key === 'totalTax') return { ...stored, visible: false };
        return stored;
    });
}


// ─── Line-item cell parts (Jira CRM-369, document version 2) ────────────────────

/**
 * The Description printed under the item name, as "Description under item name" printed it before cell parts:
 * muted grey, 90% size, just under the name, line breaks kept.
 */
export const DESCRIPTION_UNDER_NAME_PART = { key: 'description', label: '', placement: 'below', color: '#64748b', sizePct: 90, bold: false, italic: false } as const;

/**
 * Columns with the Description under the Item Name (a part of the Item Name column, id `productName-description`)
 * instead of in its own column, which stays in the table, hidden. Columns without both are returned unchanged.
 */
export function withDescriptionUnderName<T extends { key: string; visible: boolean; parts?: unknown[] }>(columns: T[]): T[] {
    const name = columns.find((c) => c.key === 'productName' && c.visible);
    const description = columns.find((c) => c.key === 'description' && c.visible);
    if (!name || !description) return columns;
    return columns.map((c) => {
        if (c === description) return { ...c, visible: false };
        if (c === name) return { ...c, parts: [{ id: 'productName-description', ...DESCRIPTION_UNDER_NAME_PART }, ...(c.parts ?? [])] };
        return c;
    });
}

/**
 * Line items saved before cell parts had a "Description under item name" switch (`descriptionUnderName`), which
 * printed the Description under the Item Name when both columns were shown. The switch becomes that part.
 */
export function upgradeLineItemParts(props: Record<string, unknown>): Record<string, unknown> {
    if (!('descriptionUnderName' in props)) return props;
    const { descriptionUnderName, ...rest } = props;
    const columns = Array.isArray(rest.columns) ? rest.columns : [];
    const plain = columns.every((c) => isObject(c) && typeof c.key === 'string' && typeof c.visible === 'boolean');
    if (descriptionUnderName !== true || !plain) return rest;
    return { ...rest, columns: withDescriptionUnderName(columns as { key: string; visible: boolean }[]) };
}

// ─── CRM-573 "GSTIN" became "GST Number" ─────────────────────────────────────────

/** Field paths renamed in CRM-573: the old path → today's (field blocks, text runs, details, rules, codes…). */
export const RENAMED_GST_PATHS: Readonly<Record<string, string>> = {
    'company.companyGstin': 'company.companyGstNumber',
    'customer.gstNo': 'customer.gstNumber',
};
/** The theme's company GST Number key before CRM-573. */
export const LEGACY_THEME_GST_KEY = 'companyGstin';
/** Default labels that said "GSTIN" before CRM-573 (a label an admin typed differently stays). */
const RELABELLED_GST_LABELS: Readonly<Record<string, string>> = {
    GSTIN: 'GST Number',
    'Customer GSTIN': 'Customer GST Number',
    'Company GSTIN': 'Company GST Number',
};
const GST_PLACEHOLDERS = Object.entries(RENAMED_GST_PATHS).map(([from, to]) => [`{${from}}`, `{${to}}`] as const);

/**
 * `value` with every renamed GST path (as a whole string, an object key or a `{path}` placeholder) moved to today's
 * path, and, when `relabel`, every old default "GSTIN" label to "GST Number". Returns the input itself when nothing
 * changes, so callers can tell.
 */
function renameGst(value: unknown, relabel: boolean): unknown {
    if (typeof value === 'string') {
        if (value in RENAMED_GST_PATHS) return RENAMED_GST_PATHS[value];
        if (relabel && value in RELABELLED_GST_LABELS) return RELABELLED_GST_LABELS[value];
        return GST_PLACEHOLDERS.reduce((text, [from, to]) => (text.includes(from) ? text.split(from).join(to) : text), value);
    }
    if (Array.isArray(value)) {
        const items = value.map((item) => renameGst(item, relabel));
        return items.some((item, i) => item !== value[i]) ? items : value;
    }
    if (!isObject(value)) return value;
    let changed = false;
    const entries = Object.entries(value).map(([key, item]) => {
        const renamedKey = RENAMED_GST_PATHS[key] ?? key;
        const renamed = renameGst(item, relabel);
        if (renamedKey !== key || renamed !== item) changed = true;
        return [renamedKey, renamed] as const;
    });
    return changed ? Object.fromEntries(entries) : value;
}

/**
 * Block step: a block still naming an old GST path (in a document, or a saved library item, which carries no version)
 * gets today's paths, and its old default "GSTIN" labels with them. A block already on today's paths is left alone.
 */
export function upgradeGstPaths(value: unknown): unknown {
    const renamed = renameGst(value, false);
    return renamed === value ? value : renameGst(renamed, true);
}

// ─── Fields removed from the CRM (CRM-586, CRM-588, CRM-618) ─────────────────────

/**
 * Field paths that no longer exist: Opportunity Name (CRM-586), the quotation's old Subject (CRM-588) and the
 * Sub-opportunity No. sub-opportunities printed with (they aren't printed since CRM-618). A template saved before still
 * names them, and the schema refuses unknown fields, so they are taken out as it is read.
 */
export const RETIRED_FIELD_PATHS: ReadonlySet<string> = new Set(['opportunity.opportunityName', 'quotation.subject', 'opportunity.subOpportunityCode']);
const RETIRED_PLACEHOLDERS = [...RETIRED_FIELD_PATHS].map((path) => `{${path}}`);

/** Whether a list entry is a reference to a retired field: a rich-text field, a table cell part, a details row or a show / hide test. */
const namesRetiredField = (item: unknown): boolean =>
    isObject(item) &&
    ((typeof item.path === 'string' && RETIRED_FIELD_PATHS.has(item.path)) ||
        (typeof item.field === 'string' && RETIRED_FIELD_PATHS.has(item.field)) ||
        (item.type === 'field' && isObject(item.attrs) && typeof item.attrs.path === 'string' && RETIRED_FIELD_PATHS.has(item.attrs.path)));

/**
 * `value` without its references to retired fields: list entries naming one are dropped, `{path}` placeholders (codes,
 * PDF properties) lose them, and a Field block printing one becomes an empty Text block (it printed nothing: the
 * value had been empty for a long time), so its place, look and show / hide rule stay. Returns the input itself
 * when nothing changes.
 */
export function dropRetiredFields(value: unknown): unknown {
    if (typeof value === 'string') {
        return RETIRED_PLACEHOLDERS.reduce((text, placeholder) => (text.includes(placeholder) ? text.split(placeholder).join('') : text), value);
    }
    if (Array.isArray(value)) {
        const kept = value.filter((item) => !namesRetiredField(item));
        const items = kept.map(dropRetiredFields);
        return kept.length === value.length && items.every((item, i) => item === value[i]) ? value : items;
    }
    if (!isObject(value)) return value;
    if (value.type === 'field' && isObject(value.props) && typeof value.props.path === 'string' && RETIRED_FIELD_PATHS.has(value.props.path)) {
        return dropRetiredFields({ ...value, type: 'text', props: { content: { type: 'doc', content: [] } } });
    }
    let changed = false;
    const entries = Object.entries(value).map(([key, item]) => {
        const next = dropRetiredFields(item);
        if (next !== item) changed = true;
        return [key, next] as const;
    });
    return changed ? Object.fromEntries(entries) : value;
}

// ─── Chains ─────────────────────────────────────────────────────────────────────

/** Every block step, in the order they were added: run on a block before the schema checks it. */
export function upgradeBlock(raw: unknown): unknown {
    const value = dropRetiredFields(upgradeGstPaths(raw));
    if (!isObject(value) || !isObject(value.props)) return value;
    if (value.type === 'lineItems') {
        const props = { ...value.props, columns: upgradeLineItemColumns(value.props.columns) };
        return { ...value, props: upgradeLineItemParts(props) };
    }
    if (value.type === 'totals') return { ...value, props: { ...value.props, rows: upgradeTotalRows(value.props.rows) } };
    return value;
}

/** Document steps: `up` turns a document of version `from` into version `from + 1` (its blocks are upgraded by upgradeBlock). */
export const DOCUMENT_UPGRADES: readonly { from: number; change: string; up: (doc: Record<string, unknown>) => Record<string, unknown> }[] = [
    {
        from: 1,
        change: 'Line-item cells hold parts (CRM-369); a header saved before CRM-348 prints on every page',
        up: (doc) => (isObject(doc.page) && doc.page.headerOn === undefined ? { ...doc, page: { ...doc.page, headerOn: 'everyPage' } } : doc),
    },
    {
        from: 2,
        change: '"GSTIN" became "GST Number" (CRM-573): the GST paths, the theme key and the default labels',
        up: (doc) => {
            const { [LEGACY_THEME_GST_KEY]: legacy, ...theme } = isObject(doc.theme) ? doc.theme : {};
            const withTheme = isObject(doc.theme) ? { ...doc, theme: legacy === undefined ? theme : { ...theme, companyGstNumber: theme.companyGstNumber ?? legacy } } : doc;
            return renameGst(withTheme, true) as Record<string, unknown>;
        },
    },
    {
        from: 3,
        change: 'Opportunity Name (CRM-586) and the quotation Subject (CRM-588) left the CRM: references to them go',
        up: (doc) => dropRetiredFields(doc) as Record<string, unknown>,
    },
];

/** A stored document brought up to DOCUMENT_VERSION (anything that isn't a document, or is newer, is left for the schema to refuse). */
export function upgradeDocument(value: unknown): unknown {
    if (!isObject(value)) return value;
    let version = value.version === undefined ? 1 : value.version;
    if (typeof version !== 'number' || version > DOCUMENT_VERSION) return value;
    let doc = value;
    for (const step of DOCUMENT_UPGRADES) {
        if (step.from !== version) continue;
        doc = step.up(doc);
        version = step.from + 1;
    }
    return { ...doc, version };
}
