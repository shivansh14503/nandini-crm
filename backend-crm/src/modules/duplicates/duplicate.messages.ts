import { duplicateOrganizationMessage } from '../../utils/organizationName.js';
import type { SeriesModule } from '../document-series/documentSeries.format.js';
import { FIELD_CATALOG, MODULE_NOUNS } from './core/catalog.js';
import type { DupModule } from './core/rules.js';
import type { CandidateRow } from './duplicate.candidates.js';

/**
 * Duplicate rules (DAT-01): the message of one match. The built-in rules keep today's wording for a visible record of
 * their own module (contact mobile, referral mobile, organization name / GST Number, tax IDs, product name);
 * every other match reads "<Field> <value> is already on <record>.". A record the user can't open is never named.
 */

/** The Document Series module whose numbers decide whether a match shows its code. */
export const SERIES_MODULE_OF: Partial<Record<DupModule, SeriesModule>> = {
    leads: 'lead',
    contacts: 'contact',
    organizations: 'organization',
    products: 'product',
    opportunities: 'opportunity',
    // Its own series, or its parent's number plus `-S<n>` while opportunity numbers are shown (CRM-592).
    'sub-opportunities': 'subOpportunity',
};

/** The code a match may show: only for modules whose numbers are shown. */
export function shownCode(module: DupModule, code: string | null, shown: ReadonlySet<string>): string | null {
    const series = SERIES_MODULE_OF[module];
    return series && shown.has(series) && code ? code : null;
}

export interface MessageHit {
    rule: { id: string; fieldSpec?: { label: string } };
    /** The saved record's module and field. */
    subjectModule: DupModule;
    field: string;
    value: string;
    target: Pick<CandidateRow, 'module' | 'name' | 'organizationName' | 'matchedField' | 'stored' | 'code'>;
    matchKind: string;
    visible: boolean;
}

const TAX_LABEL: Record<string, string> = { gstNumber: 'GST Number', panNumber: 'PAN' };

/** "organization \"ACME\"", "lead LD-4 (ACME)": the holder of a GST Number / PAN, as tax ID messages name it. */
function taxHolder(hit: MessageHit, code: string | null): string {
    const { module, name, organizationName } = hit.target;
    if (module === 'organizations') return `organization "${name}"`;
    const label = organizationName || name;
    return code ? `lead ${code} (${label})` : `lead "${label}"`;
}

export function duplicateMessage(hit: MessageHit, shown: ReadonlySet<string>): string {
    const fieldLabel = FIELD_CATALOG[hit.subjectModule][hit.field]?.label ?? hit.rule.fieldSpec?.label ?? hit.field;
    const { noun, article } = MODULE_NOUNS[hit.target.module];
    if (!hit.visible) return `${fieldLabel} ${hit.value} is already on ${article} ${noun} you can't open.`;
    const code = shownCode(hit.target.module, hit.target.code, shown);
    const own = hit.target.module === hit.subjectModule;
    // A lead's GST Number names its holder whether that is a lead or an organization.
    switch (own || hit.rule.id === 'leads.gstNumber' ? hit.rule.id : '') {
        case 'contacts.mobile':
            if (hit.target.matchedField === 'mobile') return `A contact with mobile ${hit.value} already exists (${code ? `${code} · ${hit.target.name}` : hit.target.name}).`;
            break;
        case 'referrals.mobile':
            return `A referral with mobile ${hit.value} already exists (${hit.target.name}).`;
        case 'organizations.legalName':
        case 'organizations.name':
            if (hit.matchKind === 'exact' || hit.matchKind === 'canonical') {
                const field = hit.target.matchedField === 'tradeName' ? 'tradeName' : 'organizationName';
                return duplicateOrganizationMessage(hit.matchKind, hit.target.name, { field, tradeName: field === 'tradeName' ? hit.target.stored : null });
            }
            break;
        case 'organizations.gstNumber':
            return `GST Number ${hit.value} is already registered to ${hit.target.name}.`;
        case 'leads.gstNumber':
        case 'organizations.pan':
            return `${TAX_LABEL[hit.field] ?? fieldLabel} ${hit.value} is already registered to ${taxHolder(hit, code)}.`;
        case 'products.name':
            return `A product named "${hit.value}" already exists${code ? ` (${code})` : ''}.`;
    }
    if (hit.rule.id === 'opportunities.invoiceNo' || hit.rule.id === 'sub-opportunities.invoiceNo') {
        // CRM-477: one invoice number per bill, whether the opportunity was billed in full or in parts.
        const record = hit.target.module === 'sub-opportunities' ? `sub-opportunity ${code ?? hit.target.name}` : `opportunity ${code ? `${code} · ${hit.target.name}` : `"${hit.target.name}"`}`;
        return `Invoice No ${hit.value} is already used on ${record}.`;
    }
    const who = code ? `${code} · ${hit.target.name}` : `"${hit.target.name}"`;
    return `${fieldLabel} ${hit.value} is already on ${noun} ${who}.`;
}
