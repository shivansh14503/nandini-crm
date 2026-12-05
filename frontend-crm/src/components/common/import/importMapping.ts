import type { ImportMappingList, ImportMappingOptions, SavedImportMapping } from '@/services/importMappings.service';
import { autoMapColumns } from './importConfigs';
import type { ColumnMapping, ImportEntityConfig } from './types';

/**
 * Saved column mappings (DAT-04 PR E): which mapping a new file gets, and laying a saved mapping over the file. Pure
 * except `headersKeyOf` (Web Crypto).
 */

/** The import's header normalisation (importConfigs `normalize`, backend importRun.store `normaliseHeader`). */
const normaliseHeader = (header: string) => header.toLowerCase().replace(/[\s_\-./]+/g, ' ').trim();

/** The headers as the server keys them: normalised, blanks dropped, de-duplicated, sorted. */
export const headerKeyParts = (headers: readonly string[]) => [...new Set(headers.map(normaliseHeader).filter(Boolean))].sort();

/** sha256 (hex) of the file's headers, as the server's `headersKeyOf`; null where Web Crypto isn't available. */
export async function headersKeyOf(headers: readonly string[]): Promise<string | null> {
    try {
        const subtle = globalThis.crypto?.subtle;
        if (!subtle) return null;
        const digest = await subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(headerKeyParts(headers))));
        return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
        return null;
    }
}

/** Where the file's mapping came from. */
export type AppliedMapping =
    | { kind: 'auto' }
    | { kind: 'saved'; id: string; name: string; shared: boolean }
    | { kind: 'recent'; fileName: string | null };

export interface LaidMapping {
    mapping: ColumnMapping;
    /** Saved columns the file doesn't have, by field label. */
    missingColumns: string[];
    /** Saved fields no longer on the form (removed or hidden in the Form Builder). */
    droppedFields: number;
}

/**
 * `saved` laid over the automatic matching: each saved field takes its column when the form still has the field and
 * the file the column (any case or spacing); each column is used once. Pure.
 */
export function layMapping(config: ImportEntityConfig, headers: readonly string[], saved: Record<string, string>): LaidMapping {
    const mapping = autoMapColumns(config, [...headers]);
    const byNorm = new Map(headers.map((h) => [normaliseHeader(h), h]));
    const fieldLabels = new Map(config.fields.map((f) => [f.key, f.label]));
    const missingColumns: string[] = [];
    let droppedFields = 0;
    for (const [key, header] of Object.entries(saved)) {
        if (!header) continue;
        if (!fieldLabels.has(key)) {
            droppedFields++;
            continue;
        }
        const column = byNorm.get(normaliseHeader(header));
        if (!column) {
            missingColumns.push(fieldLabels.get(key) ?? key);
            continue;
        }
        for (const [other, used] of Object.entries(mapping)) if (used === column && other !== key) mapping[other] = '';
        mapping[key] = column;
    }
    return { mapping, missingColumns, droppedFields };
}

export interface ChosenMapping extends LaidMapping {
    applied: AppliedMapping;
    options: ImportMappingOptions | null;
}

/** The config a mapping's saved options lead to (update mode with its key, or add mode). */
export type ConfigFor = (options: ImportMappingOptions | null) => ImportEntityConfig;

/**
 * The mapping a new file gets: a saved or shared mapping made from the same headers (most recently used first), else
 * the user's last import of the same headers, else a saved mapping whose columns the file all has, else automatic
 * matching. Pure.
 */
export function chooseMapping(configFor: ConfigFor, headers: readonly string[], headersKey: string | null, list: ImportMappingList | undefined): ChosenMapping {
    const items = list?.items ?? [];
    const fileHeaders = new Set(headerKeyParts(headers));
    const sameHeaders = headersKey ? items.find((m) => m.headersKey === headersKey) : undefined;
    const recent = headersKey ? list?.recent.find((r) => r.headersKey === headersKey) : undefined;
    const covered = items.find((m) => Object.values(m.mapping).some(Boolean) && Object.values(m.mapping).filter(Boolean).every((h) => fileHeaders.has(normaliseHeader(h))));
    const saved = sameHeaders ?? (recent ? undefined : covered);
    if (saved) return savedMapping(configFor, headers, saved);
    const config = configFor(null);
    if (recent) return { ...layMapping(config, headers, recent.mapping), applied: { kind: 'recent', fileName: recent.fileName }, options: null };
    return { mapping: autoMapColumns(config, [...headers]), missingColumns: [], droppedFields: 0, applied: { kind: 'auto' }, options: null };
}

/** A saved mapping applied to the file (chosen by the user or by `chooseMapping`), with its saved options. Pure. */
export function savedMapping(configFor: ConfigFor, headers: readonly string[], saved: SavedImportMapping): ChosenMapping {
    return {
        ...layMapping(configFor(saved.options), headers, saved.mapping),
        applied: { kind: 'saved', id: saved.id, name: saved.name, shared: saved.shared },
        options: saved.options,
    };
}

/** The mapped fields only (what a saved mapping keeps). Pure. */
export const mappedOnly = (mapping: ColumnMapping): Record<string, string> => Object.fromEntries(Object.entries(mapping).filter(([, header]) => Boolean(header)));
