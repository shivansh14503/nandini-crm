import { BANDS, walkBlocks, type Block, type PdfDocument, type Section, type ShowRule } from './schema.js';

/**
 * Show / hide rules (CRM-420): a section, block, table row or table column prints only when the record matches its
 * conditions (`show`) or unless it does (`hide`). The conditions are the shared condition engine's (conditions/core);
 * this file only says which registry fields a rule can test and finds the rules of a document.
 */

/** How the condition engine tests a registry field of each type; a type that is missing (images) can't be tested. */
const KIND_BY_FIELD_TYPE: Readonly<Record<string, 'text' | 'number' | 'date' | 'boolean'>> = {
    text: 'text',
    multiline: 'text',
    date: 'date',
    currency: 'number',
    number: 'number',
    boolean: 'boolean',
};

export interface ShowRuleField {
    key: string;
    label: string;
    kind: 'text' | 'number' | 'date' | 'boolean';
    /** Currency fields: money in the record's own currency, so the value box says "Amount" (CRM-668). */
    unit?: 'amount';
    group: string;
}

/** The registry's fields as condition fields (the key is the field's path). */
export function showRuleFields(fields: readonly { path: string; label: string; type: string; group: string }[]): ShowRuleField[] {
    return fields.flatMap((field) => {
        const kind = KIND_BY_FIELD_TYPE[field.type];
        return kind ? [{ key: field.path, label: field.label, kind, ...(field.type === 'currency' ? { unit: 'amount' as const } : {}), group: field.group }] : [];
    });
}

/** Whether a rule does anything: one without conditions is the same as none. */
export const hasShowRule = (rule: ShowRule | undefined): rule is ShowRule => rule !== undefined && rule.when.conditions.length > 0;

export interface ShowRuleEntry {
    rule: ShowRule;
    /** Path of the part that carries the rule, from the document (or the section / block the walk started at). */
    path: (string | number)[];
}

function collect(block: Block, path: (string | number)[], entries: ShowRuleEntry[]): void {
    if (hasShowRule(block.showWhen)) entries.push({ rule: block.showWhen, path });
    if (block.type !== 'table') return;
    block.props.columns.forEach((column, ci) => hasShowRule(column.showWhen) && entries.push({ rule: column.showWhen, path: [...path, 'props', 'columns', ci] }));
    for (const zone of ['head', 'body', 'foot'] as const) block.props[zone].forEach((row, ri) => hasShowRule(row.showWhen) && entries.push({ rule: row.showWhen, path: [...path, 'props', zone, ri] }));
}

/** The rules of a block, of its table's rows and columns, and of the blocks inside it when it is a Columns block. */
export function showRulesInBlock(block: Block, at: (string | number)[] = []): ShowRuleEntry[] {
    const entries: ShowRuleEntry[] = [];
    collect(block, at, entries);
    if (block.type === 'columns') walkBlocks(block.props.columns, [...at, 'props'], (inner, path) => collect(inner, path, entries));
    return entries;
}

export function showRulesInSection(section: Section, at: (string | number)[] = []): ShowRuleEntry[] {
    const entries: ShowRuleEntry[] = hasShowRule(section.showWhen) ? [{ rule: section.showWhen, path: at }] : [];
    walkBlocks(section.columns, at, (block, path) => collect(block, path, entries));
    return entries;
}

/** Every show / hide rule of a document. */
export const showRulesOf = (doc: PdfDocument): ShowRuleEntry[] => [
    ...(hasShowRule(doc.theme.watermark?.showWhen) ? [{ rule: doc.theme.watermark.showWhen, path: ['theme', 'watermark'] }] : []),
    ...BANDS.flatMap((band) => doc[band].flatMap((section, si) => showRulesInSection(section, [band, si]))),
];
