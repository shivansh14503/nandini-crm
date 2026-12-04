'use client';

import React from 'react';
import type { DupModule } from '@/lib/duplicates/rules';
import type { CorporateEmail } from '@/types/organization.types';
import type { DuplicateMatch } from '@/types/duplicates.types';
import { useDuplicateCheck } from './useDuplicateCheck';

export interface UseExistingRecordCheckOptions {
    mobile?: string;
    emailAddress?: CorporateEmail[];
    /** The record being edited: the server compares with its stored values, and never reports it. */
    excludeId?: string;
    /** Which kind of record the form is. */
    owner: 'lead' | 'contact';
    /** Off in view mode: no API calls. */
    enabled?: boolean;
}

export interface ExistingRecordCheck {
    /** Each match carries its rule's `action` (Block / Warn / Allow), `visible` and the matched record's `module`. */
    mobileMatches: DuplicateMatch[];
    /** Keyed by lowercased email. */
    emailMatches: Record<string, DuplicateMatch[]>;
}

const OWNER_MODULE: Record<UseExistingRecordCheckOptions['owner'], DupModule> = { lead: 'leads', contact: 'contacts' };
const NO_MOBILE_MATCHES: DuplicateMatch[] = [];
const NO_EMAIL_MATCHES: Record<string, DuplicateMatch[]> = {};

/**
 * The records that already use the form's mobile number or emails, as the duplicate rules (DAT-01) see them, so the
 * form can list them as links (see `ExistingRecordMatches`). Debounced, over POST /api/duplicates/check
 * (`useDuplicateCheck`). It never sets form errors or blocks a save: the save's 409 does that.
 */
export function useExistingRecordCheck({ mobile, emailAddress, excludeId, owner, enabled = true }: UseExistingRecordCheckOptions): ExistingRecordCheck {
    const { byField } = useDuplicateCheck({
        module: OWNER_MODULE[owner],
        recordId: excludeId,
        values: { mobile, emailAddress },
        enabled,
    });
    const mobileMatches = byField.mobile ?? NO_MOBILE_MATCHES;
    const emailList = byField.emailAddress;
    const emailMatches = React.useMemo(() => {
        if (!emailList?.length) return NO_EMAIL_MATCHES;
        const out: Record<string, DuplicateMatch[]> = {};
        for (const match of emailList) (out[match.value.toLowerCase()] ??= []).push(match);
        return out;
    }, [emailList]);
    return { mobileMatches, emailMatches };
}
