import { duplicateOrganizationMessage } from '../../utils/organizationName.js';
import type { SeriesModule } from '../document-series/documentSeries.format.js';
import { FIELD_CATALOG, MODULE_NOUNS } from './core/catalog.js';
import type { DupModule } from './core/rules.js';
import type { CandidateRow } from './duplicate.candidates.js';

/**
 * Duplicate rules (DAT-01): the message of one match. The built-in rules keep today's wording for a visible record of
 * their own module (contact mobile, referral mobile, organization name / GSTIN, tax IDs, partner name, product name);
 * every other match reads "<Field> <value> is already on <record>.". A record the user can't open is never named.
 */

/** The Document Series module whose numbers decide whether a match shows its code. */
export const SERIES_MODULE_OF: Partial<Record<DupModule, SeriesModule>> = {
    leads: 'lead',
    contacts: 'contact',
    organizations: 'organization',
    products: 'product',
};

/** The code a match may show: only for modules whose numbers are shown. */
export function shownCode(module: DupModule, code: string | null, shown: ReadonlySet<string>): string | null {
    const series = SERIES_MODULE_OF[module];
    return series && shown.has(series) && code ? code : null;
}

export interface MessageHit {
    rule: { id: string };
    /** The saved record's module and field. */
    subjectModule: DupModule;
    field: string;
    value: string;
    target: Pick<CandidateRow, 'module' | 'name' | 'organizationName' | 'matchedField' | 'stored' | 'isDeleted' | 'code'>;
    matchKind: string;
    visible: boolean;
}

const TAX_LABEL: Record<string, string> = { gstNumber: 'GSTIN', panNumber: 'PAN' };

/** "organization \"ACME\"", "lead LD-4 (ACME)": the holder of a GSTIN / PAN, as tax ID messages name it. */
function taxHolder(hit: MessageHit, code: string | null): string {
    const { module, name, organizationName } = hit.target;
    if (module === 'organizations') return `organization "${name}"`;
    if (module === 'partnerCompanies') return `partner company "${name}"`;
    const label = organizationName || name;
    return code ? `lead ${code} (${label})` : `lead "${label}"`;
}

export function duplicateMessage(hit: MessageHit, shown: ReadonlySet<string>): string {
    const fieldLabel = FIELD_CATALOG[hit.subjectModule][hit.field]?.label ?? hit.field;
    const { noun, article } = MODULE_NOUNS[hit.target.module];
    if (!hit.visible) return `${fieldLabel} ${hit.value} is already on ${article} ${noun} you can't open.`;
    const code = shownCode(hit.target.module, hit.target.code, shown);
    const own = hit.target.module === hit.subjectModule;
    switch (own ? hit.rule.id : '') {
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
        case 'organizations.gstin':
            return `GSTIN ${hit.value} is already registered to ${hit.target.name}.`;
        case 'leads.gstin':
        case 'organizations.pan':
        case 'partnerCompanies.gstin':
        case 'partnerCompanies.pan':
            return `${TAX_LABEL[hit.field] ?? fieldLabel} ${hit.value} is already registered to ${taxHolder(hit, code)}.`;
        case 'partnerCompanies.name':
            return hit.target.isDeleted
                ? `A deleted partner company is still named "${hit.value}". Choose a different name.`
                : `A partner company named "${hit.value}" already exists.`;
        case 'products.name':
            return `A product named "${hit.value}" already exists${code ? ` (${code})` : ''}.`;
    }
    const who = code ? `${code} · ${hit.target.name}` : `"${hit.target.name}"`;
    return `${fieldLabel} ${hit.value} is already on ${noun} ${who}.`;
}
