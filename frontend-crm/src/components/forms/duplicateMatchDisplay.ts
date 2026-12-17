import ApartmentIcon from '@mui/icons-material/Apartment';
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined';
import AssignmentIndOutlinedIcon from '@mui/icons-material/AssignmentIndOutlined';
import RecordVoiceOverOutlinedIcon from '@mui/icons-material/RecordVoiceOverOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import TrendingUpOutlinedIcon from '@mui/icons-material/TrendingUpOutlined';
import { ROUTES } from '@/config/constants';
import { MODULE_NOUNS, targetFieldLabel } from '@/lib/duplicates/catalog';
import type { DupAction, DupModule } from '@/lib/duplicates/rules';
import type { ExistingRecordMatch } from '@/services/lead.service';
import type { SeriesModule } from '@/types/documentSeries.types';
import type { ModuleKey } from '@/theme/moduleColors';
import type { DuplicateMatch } from '@/types/duplicates.types';

/**
 * Duplicate rules (DAT-01): how a matched record is shown (ExistingRecordMatches, DuplicateWarningDialog, the admin
 * test panel). One map per module, so every place links and labels the five modules alike.
 */

/** The record's view page (opened in a new tab, so the form being filled isn't lost). */
export const DUPLICATE_MODULE_ROUTE: Record<DupModule, (id: string) => string> = {
    leads: ROUTES.LEAD_DETAIL,
    contacts: ROUTES.CONTACT_DETAIL,
    organizations: ROUTES.ORGANIZATION_DETAIL,
    referrals: ROUTES.REFERRAL_DETAIL,
    products: ROUTES.PRODUCT_DETAIL,
    opportunities: ROUTES.OPPORTUNITY_DETAIL,
    'sub-opportunities': ROUTES.SUB_OPPORTUNITY_DETAIL,
};

/** The Document Series module whose "show number" switch decides whether the code shows; referrals have none. */
export const DUPLICATE_MODULE_SERIES: Partial<Record<DupModule, SeriesModule>> = {
    leads: 'lead',
    contacts: 'contact',
    organizations: 'organization',
    products: 'product',
    opportunities: 'opportunity',
    // Its own series, or its parent's number plus `-S<n>` while opportunity numbers are shown (CRM-592).
    'sub-opportunities': 'subOpportunity',
};

export const DUPLICATE_MODULE_ICON: Record<DupModule, typeof ApartmentIcon> = {
    leads: AssignmentIndOutlinedIcon,
    contacts: PersonOutlinedIcon,
    organizations: ApartmentIcon,
    referrals: RecordVoiceOverOutlinedIcon,
    products: Inventory2OutlinedIcon,
    opportunities: TrendingUpOutlinedIcon,
    'sub-opportunities': ReceiptLongOutlinedIcon,
};

/** The module colour of a matched record (a sub-opportunity is tinted as its parent opportunity). */
export const duplicateModuleColorKey = (module: DupModule): ModuleKey => (module === 'sub-opportunities' ? 'opportunities' : module);

/** "Lead", "Organization"… for chips. */
export const duplicateModuleChipLabel = (module: DupModule): string => {
    const { noun } = MODULE_NOUNS[module];
    return noun.charAt(0).toUpperCase() + noun.slice(1);
};

/** "a contact" / "an organization". */
export const duplicateModuleWithArticle = (module: DupModule): string => `${MODULE_NOUNS[module].article} ${MODULE_NOUNS[module].noun}`;

/** One matched record as the match lists show it. */
export interface RecordMatchView {
    key: string;
    module: DupModule;
    action: DupAction;
    visible: boolean;
    id?: string;
    code?: string | null;
    name?: string;
    organizationName?: string | null;
    ownerName?: string | null;
    /** "Mobile: +919811234567 (Office phone)", when known. */
    matchedOn?: string;
    /** The full match, when it came from the duplicate rules (not the legacy lookup). */
    match?: DuplicateMatch;
}

const LEGACY_MODULE: Record<ExistingRecordMatch['entityType'], DupModule> = { Lead: 'leads', Contact: 'contacts', Organization: 'organizations' };

const isDuplicateMatch = (m: DuplicateMatch | ExistingRecordMatch): m is DuplicateMatch => 'ruleId' in m;

/** "Matched on Mobile: +919811234567 (Office phone)". */
export function matchedOnText(match: DuplicateMatch): string {
    // A "Same value" rule (CRM-462) matches the same field, named by `fieldLabel`.
    const column = match.method === 'value' ? match.fieldLabel : targetFieldLabel(match.module, match.matchedField);
    const suffix = column && column !== match.fieldLabel ? ` (${column})` : '';
    return `${match.fieldLabel}: ${match.value}${suffix}`;
}

/** A duplicate-rules match, or the legacy `ExistingRecordMatch` shape (always a visible warn), as a list row. */
export function toRecordMatchView(m: DuplicateMatch | ExistingRecordMatch): RecordMatchView {
    if (!isDuplicateMatch(m)) {
        return { key: `${m.entityType}:${m.id}`, module: LEGACY_MODULE[m.entityType], action: 'warn', visible: true, id: m.id, code: m.code, name: m.name, organizationName: m.organizationName };
    }
    return {
        key: m.ref,
        module: m.module,
        action: m.action,
        visible: m.visible && Boolean(m.id),
        id: m.id,
        code: m.code,
        name: m.name,
        organizationName: m.organizationName,
        ownerName: m.ownerName,
        matchedOn: matchedOnText(m),
        match: m,
    };
}

const ACTION_RANK: Record<DupAction, number> = { block: 3, warn: 2, allow: 1 };

/** The strongest action of a list (block over warn over allow). */
export function strongestAction(actions: readonly DupAction[]): DupAction {
    return actions.reduce<DupAction>((best, a) => (ACTION_RANK[a] > ACTION_RANK[best] ? a : best), 'allow');
}

/** One sentence for a match, e.g. "GST Number 29ABCDE1234F1Z5 is already on organization ORG-4 · ACME." */
export function duplicateMatchMessage(match: DuplicateMatch): string {
    if (!match.visible || !match.name) return `${match.fieldLabel} ${match.value} is already on ${duplicateModuleWithArticle(match.module)} you can't open.`;
    const who = [match.code, match.name].filter(Boolean).join(' · ');
    return `${match.fieldLabel} ${match.value} is already on ${MODULE_NOUNS[match.module].noun} ${who}.`;
}
