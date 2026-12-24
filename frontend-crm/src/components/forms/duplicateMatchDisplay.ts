import ApartmentIcon from '@mui/icons-material/Apartment';
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined';
import AssignmentIndOutlinedIcon from '@mui/icons-material/AssignmentIndOutlined';
import RecordVoiceOverOutlinedIcon from '@mui/icons-material/RecordVoiceOverOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import { ROUTES } from '@/config/constants';
import { MODULE_NOUNS, targetFieldLabel } from '@/lib/duplicates/catalog';
import type { DupAction, DupModule } from '@/lib/duplicates/rules';
import type { ExistingRecordMatch } from '@/services/lead.service';
import type { SeriesModule } from '@/types/documentSeries.types';
import type { DuplicateMatch, MatchedModule } from '@/types/duplicates.types';

/**
 * Duplicate rules (DAT-01): how a matched record is shown (ExistingRecordMatches, DuplicateWarningDialog, the admin
 * test panel). One map per module, so every place links and labels the five modules alike.
 */

/** The record's view page (opened in a new tab, so the form being filled isn't lost). */
export const DUPLICATE_MODULE_ROUTE: Record<MatchedModule, (id: string) => string> = {
    leads: ROUTES.LEAD_DETAIL,
    contacts: ROUTES.CONTACT_DETAIL,
    organizations: ROUTES.ORGANIZATION_DETAIL,
    referrals: ROUTES.REFERRAL_DETAIL,
    products: ROUTES.PRODUCT_DETAIL,
    documents: ROUTES.DOCUMENT_DETAIL,
};

/** The Document Series module whose "show number" switch decides whether the code shows; referrals have none. */
export const DUPLICATE_MODULE_SERIES: Partial<Record<MatchedModule, SeriesModule>> = {
    leads: 'lead',
    contacts: 'contact',
    organizations: 'organization',
    products: 'product',
};

export const DUPLICATE_MODULE_ICON: Record<MatchedModule, typeof ApartmentIcon> = {
    leads: AssignmentIndOutlinedIcon,
    contacts: PersonOutlinedIcon,
    organizations: ApartmentIcon,
    referrals: RecordVoiceOverOutlinedIcon,
    products: Inventory2OutlinedIcon,
    documents: DescriptionOutlinedIcon,
};

/** "document" / "a": the module's words in a sentence. */
export const duplicateModuleNoun = (module: MatchedModule): { noun: string; article: 'a' | 'an' } => (module === 'documents' ? { noun: 'document', article: 'a' } : MODULE_NOUNS[module]);

/** "Lead", "Organization"… for chips. */
export const duplicateModuleChipLabel = (module: MatchedModule): string => {
    const { noun } = duplicateModuleNoun(module);
    return noun.charAt(0).toUpperCase() + noun.slice(1);
};

/** "a contact" / "an organization". */
export const duplicateModuleWithArticle = (module: MatchedModule): string => `${duplicateModuleNoun(module).article} ${duplicateModuleNoun(module).noun}`;

/** One matched record as the match lists show it. */
export interface RecordMatchView {
    key: string;
    module: MatchedModule;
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

/** The matched record's column, when it isn't the user's own field ("Office phone" for a Mobile); '' otherwise. */
export function otherMatchedColumn(match: DuplicateMatch): string {
    // A "Same value" rule (CRM-462) matches the same field, named by `fieldLabel`; so does an opportunity's document.
    const column = match.method === 'value' || match.module === 'documents' ? match.fieldLabel : targetFieldLabel(match.module, match.matchedField);
    return column && column !== match.fieldLabel ? column : '';
}

/** "Matched on Mobile: +919811234567 (Office phone)". */
export function matchedOnText(match: DuplicateMatch): string {
    const column = otherMatchedColumn(match);
    const suffix = column ? ` (${column})` : '';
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
    return `${match.fieldLabel} ${match.value} is already on ${duplicateModuleNoun(match.module).noun} ${who}.`;
}
