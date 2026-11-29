'use client';

import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useLookupSuggestions } from '@/hooks/queries/useRecordLookups';

export interface OrgContactSuggestionOptions {
    enabled?: boolean;
    /** The organization the form names. */
    organizationName?: string | null;
    /**
     * Its record id, when the form is linked to one: contacts linked to it by id, plus those tied to it by name only
     * (no organization id, same name), as the forms' old browser rule did. Without it, by exact name.
     */
    organizationId?: string | null;
}

/**
 * Contact suggestions for a form's Contact field (CRM-153: from `GET /api/lookups/contacts`, never a downloaded
 * table): the chosen organization's contacts when it has any on file, else every contact. Contacts who left their job
 * are never offered. Same rule the Ticket, Opportunity and Contract forms applied to the full contact list.
 */
export function useOrgContactSuggestions(contactText: string | null | undefined, options: OrgContactSuggestionOptions = {}) {
    const { enabled = true } = options;
    // The organization is typed too: wait for it to settle before narrowing.
    const orgName = useDebouncedValue((options.organizationName ?? '').trim(), 250);
    const orgId = (options.organizationId ?? '').trim();
    const narrow = orgId ? { organizationId: orgId, organizationName: orgName || undefined } : orgName ? { organizationName: orgName } : null;
    // Whether the organization has any (pickable) contact at all, whatever is typed.
    const orgHasAny = useLookupSuggestions('contact', '', { ...narrow, limit: 1, enabled: enabled && Boolean(narrow) });
    const hasOrgContacts = Boolean(narrow) && orgHasAny.items.length > 0;
    const ofOrg = useLookupSuggestions('contact', contactText ?? '', { ...narrow, enabled: enabled && hasOrgContacts });
    const all = useLookupSuggestions('contact', contactText ?? '', { enabled: enabled && !hasOrgContacts });
    const active = hasOrgContacts ? ofOrg : all;
    return { names: active.names, items: active.items, isFetching: active.isFetching || orgHasAny.isFetching };
}
