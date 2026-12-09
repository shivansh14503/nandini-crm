'use client';

import React from 'react';
import { ExistingRecordMatches } from '@/components/forms/ExistingRecordMatches';
import type { DuplicateMatch } from '@/types/duplicates.types';
import { organizationService, type OrganizationUniqueCheck, type SimilarOrganizationMatch } from '@/services/organization.service';
import {
    compareOrganizationNames,
    duplicateOrganizationMessage,
    type OrgNameMatchField,
    type OrgNameMatchKind,
} from '@/utils/organizationName';

/** The fields a suggestion row shows; built from the server's matches. */
export interface OrganizationSuggestionRecord {
    id: string;
    accountCode: string;
    organizationName: string;
    tradeName?: string | null;
    billingCity?: string | null;
    billingState?: string | null;
    accountStatus?: string | null;
    gstNumber?: string | null;
}

export interface OrganizationNameSuggestion {
    record: OrganizationSuggestionRecord;
    matchKind: OrgNameMatchKind;
    score: number;
    reason?: string;
    /** The typed name matched this organization's legal name or its trade name. */
    matchedField: OrgNameMatchField;
}

/** An existing organization with the same legal name or trade name (exact or canonically equal). */
export interface OrganizationNameDuplicate {
    matchKind: 'exact' | 'canonical';
    matchedField: OrgNameMatchField;
    record: OrganizationSuggestionRecord;
    message: string;
    /** The matched records, for `ExistingRecordMatches` (empty from an older server: `message` is shown then). */
    matches: DuplicateMatch[];
}

export interface UseOrganizationNameCheckOptions {
    name: string;
    /** The record being edited, so its own name is neither suggested nor flagged. */
    organizationId?: string;
    /** Off in view mode / closed drawers: no API calls. */
    enabled?: boolean;
}

/** A warn match on the name (duplicate rules, DAT-01): shown as a note, never as a form error. */
export interface OrganizationNameWarning {
    message: string;
    /** The matched records, for `ExistingRecordMatches` (empty from an older server: `message` is shown then). */
    matches: DuplicateMatch[];
}

export interface OrganizationNameCheck {
    suggestions: OrganizationNameSuggestion[];
    /** A match a duplicate rule blocks: the form can't be saved with it. */
    duplicate: OrganizationNameDuplicate | null;
    /** A match a duplicate rule only warns about: the save asks to confirm it. */
    warning: OrganizationNameWarning | null;
    /** A server check for the current name is pending. */
    checking: boolean;
    /** The server has answered for the current name. */
    checked: boolean;
    /** Skips the remaining debounce (e.g. on blur). */
    checkNow: () => void;
}

const MIN_SUGGEST_LENGTH = 2;
const SUGGESTION_LIMIT = 6;
const CHECK_DEBOUNCE_MS = 250;

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const fromServerMatch = ({ matchKind, matchedField, ...record }: SimilarOrganizationMatch): OrganizationSuggestionRecord => record;

/**
 * Live duplicate detection + suggestions for an organization name, from the debounced `check-unique` call (it sees
 * every live record and ranks up to six legal-name, trade-name, canonical and similar matches). CRM-153: no
 * organization list is downloaded for this. While the check for new text is pending, the previous answer's
 * suggestions stay on screen (re-scored against the new text); the duplicate verdict waits for the current text.
 */
export function useOrganizationNameCheck({ name, organizationId, enabled = true }: UseOrganizationNameCheckOptions): OrganizationNameCheck {
    const trimmed = (name ?? '').trim();
    const active = enabled && trimmed.length > 0;

    // The last settled check: `result` is absent when the request failed (offline / timeout).
    const [server, setServer] = React.useState<{ key: string; result?: OrganizationUniqueCheck } | null>(null);
    const [checkNowTick, setCheckNowTick] = React.useState(0);
    const checkNowRef = React.useRef(false);
    const key = `${organizationId ?? ''}\u0000${trimmed}`;

    React.useEffect(() => {
        if (!active) return;
        const controller = new AbortController();
        const delay = checkNowRef.current ? 0 : CHECK_DEBOUNCE_MS;
        checkNowRef.current = false;
        const timer = setTimeout(async () => {
            try {
                const result = await organizationService.checkUnique({ organizationName: trimmed, excludeId: organizationId }, controller.signal);
                if (!controller.signal.aborted) setServer({ key, result });
            } catch {
                // Offline / timeout: no verdict; the server re-checks on save.
                if (!controller.signal.aborted) setServer({ key });
            }
        }, delay);
        return () => {
            controller.abort();
            clearTimeout(timer);
        };
    }, [key, trimmed, organizationId, active, checkNowTick]);

    const settled = active && server?.key === key;
    const serverResult = settled ? server?.result : undefined;

    // Suggestions: the answer for this text, else (while it is pending) the last answer for this record's check.
    const sameRecord = server?.key.startsWith(`${organizationId ?? ''}\u0000`) ?? false;
    const shownResult = serverResult ?? (active && sameRecord ? server?.result : undefined);

    const suggestions = React.useMemo<OrganizationNameSuggestion[]>(() => {
        if (!active || trimmed.length < MIN_SUGGEST_LENGTH) return [];
        const byId = new Map<string, OrganizationNameSuggestion>();
        for (const match of shownResult?.suggestions ?? []) {
            if (byId.has(match.id) || match.id === organizationId) continue;
            const matchedField = match.matchedField ?? 'organizationName';
            const compared = compareOrganizationNames(trimmed, matchedField === 'tradeName' ? (match.tradeName ?? '') : match.organizationName);
            const { score, reason } = compared;
            // A kept answer for older text: how each match compares with this text is worked out here (as the browser
            // did before), until the current answer arrives.
            const matchKind = shownResult === serverResult || compared.matchKind === 'none' ? match.matchKind : compared.matchKind;
            byId.set(match.id, { record: fromServerMatch(match), matchKind, score: score || 0.75, reason, matchedField });
        }
        return [...byId.values()]
            .sort((a, b) => b.score - a.score || a.record.organizationName.localeCompare(b.record.organizationName))
            .slice(0, SUGGESTION_LIMIT);
    }, [active, trimmed, shownResult, serverResult, organizationId]);

    const duplicate = React.useMemo<OrganizationNameDuplicate | null>(() => {
        if (!active) return null;
        if (serverResult) {
            // Only a block is a duplicate here; a warn verdict comes back as `warning` (exists: false).
            if (!serverResult.exists || serverResult.action === 'warn' || serverResult.field !== 'organizationName') {
                return null;
            }
            const hidden = serverResult.visible === false || !serverResult.organizationName;
            if (hidden && !serverResult.message) return null;
            const matchKind = serverResult.matchKind === 'canonical' ? 'canonical' : 'exact';
            const matchedField = serverResult.matchedField ?? 'organizationName';
            const record = suggestions.find((s) => s.record.id === serverResult.id)?.record ?? {
                id: serverResult.id ?? '',
                accountCode: serverResult.accountCode ?? '',
                organizationName: serverResult.organizationName ?? '',
                tradeName: serverResult.tradeName ?? null,
            };
            return {
                matchKind,
                matchedField,
                record,
                matches: serverResult.matches ?? [],
                message:
                    serverResult.message ||
                    duplicateOrganizationMessage(matchKind, record.organizationName, { field: matchedField, tradeName: record.tradeName }),
            };
        }
        // No verdict until the server answers for this text.
        return null;
    }, [active, serverResult, suggestions]);

    const warning = React.useMemo<OrganizationNameWarning | null>(() => {
        const found = active ? serverResult?.warning : undefined;
        return found && found.field === 'organizationName' && found.message ? { message: found.message, matches: serverResult?.matches ?? [] } : null;
    }, [active, serverResult]);

    const isChecking = active && !settled;
    const checkNow = React.useCallback(() => {
        if (!isChecking) return;
        checkNowRef.current = true;
        setCheckNowTick((n) => n + 1);
    }, [isChecking]);

    return { suggestions, duplicate, warning, checking: isChecking, checked: Boolean(serverResult), checkNow };
}

/**
 * The Organization Name note for a check's verdict: the matched records with a link to each (red for a block, amber
 * for a warning), as every duplicate note shows them; the verdict's sentence when the server sent no records.
 */
export function organizationNameNotice(check: Pick<OrganizationNameCheck, 'duplicate' | 'warning'>, { informational = false } = {}): React.ReactNode {
    const verdict = check.duplicate ?? check.warning;
    if (!verdict) return undefined;
    if (verdict.matches.length === 0) return verdict.message;
    // A lead for a company already in CRM is valid: there an organization's block only informs (amber, never red).
    const matches = informational ? verdict.matches.map((m) => (m.action === 'block' ? { ...m, action: 'warn' as const } : m)) : verdict.matches;
    return React.createElement(ExistingRecordMatches, { matches, title: 'Organization Name already in CRM' });
}
