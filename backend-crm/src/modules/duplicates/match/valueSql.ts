import { Prisma } from '../../../generated/prisma/client.js';
import type { ValueType } from '../core/catalog.js';
import type { DupModule, FieldSpec } from '../core/rules.js';
import { LIST_COLUMNS } from '../duplicate.fields.js';

/**
 * "Same value" rules (CRM-462): where a form field's value is stored and the SQL of its match key, the same text
 * `normaliseFieldValues` makes in JS, so the save check, the as-you-type check and the duplicate finder's groups agree.
 * Server only. Every identifier comes from code (the module's table and columns); a custom field's key is written as an
 * escaped N'…' literal.
 */

/** The table of each module. */
export const MODULE_TABLES: Record<DupModule, string> = {
    leads: 'Lead',
    contacts: 'Contact',
    organizations: 'Organization',
    referrals: 'Referral',
    products: 'Product',
    opportunities: 'Opportunity',
    'sub-opportunities': 'SubOpportunity',
};

const COLUMNS: Record<DupModule, ReadonlySet<string>> = {
    leads: new Set(Object.values(Prisma.LeadScalarFieldEnum)),
    contacts: new Set(Object.values(Prisma.ContactScalarFieldEnum)),
    organizations: new Set(Object.values(Prisma.OrganizationScalarFieldEnum)),
    referrals: new Set(Object.values(Prisma.ReferralScalarFieldEnum)),
    products: new Set(Object.values(Prisma.ProductScalarFieldEnum)),
    opportunities: new Set(Object.values(Prisma.OpportunityScalarFieldEnum)),
    'sub-opportunities': new Set(Object.values(Prisma.SubOpportunityScalarFieldEnum)),
};

/** `N'text'` with quotes doubled. */
export const sqlLiteral = (text: string): string => `N'${text.replace(/'/g, "''")}'`;
const column = (alias: string, name: string) => `${alias}.[${name.replace(/]/g, ']]')}]`;
const safeJson = (expr: string) => `CASE WHEN ISJSON(${expr}) = 1 THEN ${expr} END`;
const jsonPath = (key: string) => `$."${key.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** Where a field's value is: one scalar, or a JSON list (multi-selects). */
export type ValueSourceSql = { scalar: string } | { list: string };

/**
 * The SQL of a field's stored value on the row aliased `alias`: a custom field's value in the custom data, a built-in
 * multi-select's JSON list column, or the column of the field's own name. Null when the table has no such column.
 */
export function valueSourceSql(module: DupModule, field: string, spec: Pick<FieldSpec, 'custom' | 'valueType'>, alias: string): ValueSourceSql | null {
    if (spec.custom) {
        const doc = safeJson(column(alias, 'customDataJson'));
        if (spec.valueType === 'options') return { list: `JSON_QUERY(${doc}, ${sqlLiteral(jsonPath(field))})` };
        // OPENJSON rather than JSON_VALUE: it reads long text past 4,000 characters, and a linked record's object.
        return { scalar: `(SELECT TOP 1 [cf].[value] FROM OPENJSON(${doc}) AS [cf] WHERE [cf].[key] = ${sqlLiteral(field)})` };
    }
    const listColumn = LIST_COLUMNS[module]?.[field];
    if (listColumn) return { list: safeJson(column(alias, listColumn)) };
    return COLUMNS[module].has(field) ? { scalar: column(alias, field) } : null;
}

/** A list item's key: trimmed and lower-cased. */
export const LIST_ITEM_KEY = `LOWER(LTRIM(RTRIM(CAST([j].[value] AS NVARCHAR(4000)))))`;

/**
 * The SQL of a field's match key (NULL or '' when it has none). Text is trimmed and lower-cased; a number is written
 * as `numberKey` writes it; a date is its day; a ticked box is 'yes'; a linked record is its id; a multi-select is its
 * picked options, sorted and joined by '|'; a phone is the stored text (compared with the number's stored forms).
 */
export function valueKeySql(source: ValueSourceSql, valueType: ValueType): string {
    if ('list' in source) {
        return `(SELECT STRING_AGG([d].[v], N'|') WITHIN GROUP (ORDER BY [d].[v]) FROM (SELECT DISTINCT ${LIST_ITEM_KEY} AS [v] FROM OPENJSON(${source.list}) AS [j]) AS [d] WHERE [d].[v] <> N'')`;
    }
    const value = source.scalar;
    const text = `LTRIM(RTRIM(CAST(${value} AS NVARCHAR(MAX))))`;
    switch (valueType) {
        case 'number':
            return `FORMAT(TRY_CONVERT(DECIMAL(38, 10), ${value}), 'G29', 'en-US')`;
        case 'date':
            return `CONVERT(NVARCHAR(10), ${value}, 23)`;
        case 'yesNo':
            return `CASE WHEN LOWER(${text}) IN (N'true', N'yes', N'1', N'on') THEN N'yes' END`;
        case 'record':
            return `LOWER(LTRIM(RTRIM(CASE WHEN ISJSON(${value}) = 1 THEN JSON_VALUE(${value}, '$.id') ELSE CAST(${value} AS NVARCHAR(4000)) END)))`;
        case 'phone':
            return text;
        default:
            return `LOWER(${text})`;
    }
}

/** The SQL of a field's stored value as shown (a list as its JSON text). */
export const storedSql = (source: ValueSourceSql): string => ('list' in source ? source.list : `CAST(${source.scalar} AS NVARCHAR(4000))`);
