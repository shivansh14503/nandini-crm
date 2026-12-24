import type { DupModule } from '@/lib/duplicates/rules';

export type ImportEntityType =
    | 'organizations'
    | 'contacts'
    | 'products'
    | 'leads'
    | 'opportunities'
    | 'tickets'
    | 'quotations'
    | 'contracts'
    | 'referrals'
    | 'activities'
    | 'sub-opportunities'
    | 'documents';

/**
 * The import entities that have duplicate rules (Admin › Data › Duplicate Rules, DAT-01): their import asks what to do
 * with a row that looks like an existing record. The other entities have no duplicate rules.
 */
export const IMPORT_DUPLICATE_MODULE: Partial<Record<ImportEntityType, DupModule>> = {
    leads: 'leads',
    contacts: 'contacts',
    organizations: 'organizations',
    referrals: 'referrals',
    products: 'products',
};

/**
 * "Undo this import" works on modules whose records are edited and deleted on their own. What is kept on an opportunity
 * isn't: those rows are removed with the list's Bulk action › Delete Selected. Backend: IMPORT_UNDO_NOT_SUPPORTED.
 */
export const canUndoImportOf = (entity: ImportEntityType): boolean => entity !== 'sub-opportunities' && entity !== 'documents';

export interface ImportFieldDef {
    /** The form's field key (custom fields: `customFields.<key>`), which is also the key the row values are sent under. */
    key: string;
    label: string;
    required: boolean;
    /** Lower-case alternative header names used for smart auto-matching. */
    aliases: string[];
    sample: [string, string];
    /** Form Builder field type (text, select, multiselect, date, datetime, checkbox, phone, email, amount …). */
    fieldType?: string;
    /** Active dropdown options of a select / multi-select field (value stored, label shown). */
    options?: { value: string; label: string }[];
    /** A pick-or-type dropdown (the product's Manufacturer): a cell naming no option is kept as typed and added to the dropdown. */
    openOptions?: boolean;
    /** One line under the field on the mapping step: the expected format, or what a blank cell becomes. */
    hint?: string;
    /** Form section the field sits in (groups the mapping step). */
    section?: string;
    /**
     * A column the import reads that isn't a field of the module's form (a quotation's line item Product, Quantity …):
     * `buildImportConfig` keeps it after the form's fields instead of dropping it.
     */
    importOnly?: boolean;
}

export interface ImportEntityConfig {
    /** A module of the shared import (/api/import), or an admin list with its own import (Admin › Holidays, Users). */
    entity: ImportEntityType | 'holidays' | 'users';
    singular: string;
    plural: string;
    fields: ImportFieldDef[];
    /** Conditional rules across a row's normalized values (e.g. Referred By for Lead Source CA); error messages. */
    rowRules?: (values: Record<string, string>) => string[];
}

/** A raw parsed row keyed by the file's own header names. */
export type RawRow = Record<string, string>;

export interface ParsedFile {
    fileName: string;
    headers: string[];
    rows: RawRow[];
}

/** entity field key -> file header (empty string = not mapped) */
export type ColumnMapping = Record<string, string>;

export interface MappedRow {
    rowNumber: number;
    values: Record<string, string>;
    errors: string[];
    /** The error of each cell that failed, by field key (highlighted in the preview). */
    cellErrors: Record<string, string>;
}

/** The import wizard's steps (the full-size progress dialog of a background import shows the last one). */
export const IMPORT_STEPS = ['Upload File', 'Map Columns', 'Preview & Import', 'Results'] as const;
