'use client';

import React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys, useResolvedLookupRecord, useServerLookupModal } from '@/hooks/queries';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { usePermissions } from '@/hooks/usePermissions';
import { isListedUser } from '@/services/masterData.store';
import { ROUTES } from '@/config/constants';
import type { Contact } from '@/types/contact.types';
import type { ContactListRow } from '@/services/contact.service';
import type { EntityLookupModalProps } from '@/types/lookup.types';
import { GenericLookupModal } from './GenericLookupModal';
import { CONTACT_LOCKED_FILTERS, CONTACT_LOOKUP_PRESET, withAllOption, type ContactLookupRow } from './lookupConfigs';

/** List filter (backend `CONTACT_ORGANIZATION_FILTER`): the contact's organization is exactly the value. */
const CONTACT_ORGANIZATION_FILTER = 'contactOrganization';

/** Customer Type belongs to the contact's organization: the server sends it with each row. */
const toLookupRow = (c: ContactListRow): ContactLookupRow => ({ ...c, customerType: c.organizationCustomerType ?? '' });

export function ContactLookupModal({ open, onClose, onSelect, selectedValue, initialFilterValues, lockedFilterValues }: EntityLookupModalProps<Contact>) {
    const queryClient = useQueryClient();
    const { users } = useMasterData();
    const { can } = usePermissions();

    // A form tied to an organization (quotation, opportunity, contract, ticket) locks the Organization Name filter to
    // it: only that organization's contacts are listed (exact name, CRM-244). Left Job stays fixed at No.
    const lockedOrg = lockedFilterValues?.organizationName?.trim() ?? '';
    const lockedFilters = React.useMemo(
        () => ({ ...CONTACT_LOCKED_FILTERS, ...(lockedOrg ? { organizationName: lockedOrg } : {}) }),
        [lockedOrg]
    );
    const extraCriteria = React.useMemo(
        () => (lockedOrg ? { conditions: { [CONTACT_ORGANIZATION_FILTER]: { op: 'in' as const, values: [lockedOrg] } } } : undefined),
        [lockedOrg]
    );

    // Assigned-to options come from the user directory, which loads after module import.
    const filterFields = React.useMemo(() => {
        const owners = users
            .filter((u) => u.status === 'Active' && isListedUser(u))
            .map((u) => ({ value: u.username, label: u.name || u.username }))
            .sort((a, b) => a.label.localeCompare(b.label));
        return CONTACT_LOOKUP_PRESET.filterFields.map((f) => (f.key === 'assignedTo' ? { ...f, options: withAllOption(owners) } : f));
    }, [users]);

    // Pages of POST /api/contacts/lookup (filtered and sorted on the server), only while open. Under the contacts list
    // key, so contacts created or edited elsewhere show up without reopening.
    const server = useServerLookupModal('contacts', {
        open,
        spec: CONTACT_LOOKUP_PRESET.serverSpec,
        filterFields,
        lockedFilterValues: lockedFilters,
        extraCriteria,
        mapRow: toLookupRow,
        // The form's organization fills the Organization Name filter: open on its top contacts (CRM-538).
        autoSearch: Boolean(lockedOrg),
    });

    // "Create Contact" opens the full contact form in a new tab; coming back reloads the popup's pages so the new
    // contact can be picked straight away (lists don't refetch on focus app-wide).
    React.useEffect(() => {
        if (!open) return;
        const onFocus = () => {
            void queryClient.invalidateQueries({ queryKey: [...queryKeys.contacts.lists(), 'lookup'] });
            void queryClient.invalidateQueries({ queryKey: [...queryKeys.contacts.lists(), 'lookup-count'] });
        };
        window.addEventListener('focus', onFocus);
        return () => window.removeEventListener('focus', onFocus);
    }, [open, queryClient]);

    // The contact the field names (exact name, still in their job first), else an exact name among the loaded rows.
    const selected = selectedValue?.trim().toLowerCase();
    const resolved = useResolvedLookupRecord('contact', selectedValue, { enabled: open });
    const selectedId = !selected
        ? undefined
        : resolved.data
          ? resolved.data.id
          : server.rows.find((c) => c.name.trim().toLowerCase() === selected)?.id;
    return (
        <GenericLookupModal<ContactLookupRow>
            open={open}
            onClose={onClose}
            onSelect={onSelect}
            server={server}
            selectedId={selectedId}
            {...CONTACT_LOOKUP_PRESET}
            subtitle={lockedOrg ? `Contacts of ${lockedOrg}. Click a row to choose it.` : CONTACT_LOOKUP_PRESET.subtitle}
            filterFields={filterFields}
            initialFilterValues={initialFilterValues}
            // Contacts still in their job only: Left Job is fixed at No (and the organization, when the form has one).
            lockedFilterValues={lockedFilters}
            createAction={
                can('contacts', 'create')
                    ? { label: 'Create Contact', onClick: () => window.open(ROUTES.CONTACT_NEW, '_blank', 'noopener') }
                    : undefined
            }
        />
    );
}
