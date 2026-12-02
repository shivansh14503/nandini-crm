'use client';

import React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys, useResolvedLookupRecord, useServerLookupModal } from '@/hooks/queries';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { isListedUser } from '@/services/masterData.store';
import { ROUTES } from '@/config/constants';
import type { Contact } from '@/types/contact.types';
import type { ContactListRow } from '@/services/contact.service';
import type { EntityLookupModalProps } from '@/types/lookup.types';
import { GenericLookupModal } from './GenericLookupModal';
import { CONTACT_LOCKED_FILTERS, CONTACT_LOOKUP_PRESET, type ContactLookupRow } from './lookupConfigs';

/** Customer Type belongs to the contact's organization: the server sends it with each row. */
const toLookupRow = (c: ContactListRow): ContactLookupRow => ({ ...c, customerType: c.organizationCustomerType ?? '' });

export function ContactLookupModal({ open, onClose, onSelect, selectedValue }: EntityLookupModalProps<Contact>) {
    const queryClient = useQueryClient();
    const { users } = useMasterData();

    // Assigned-to options come from the user directory, which loads after module import.
    const filterFields = React.useMemo(() => {
        const owners = users
            .filter((u) => u.status === 'Active' && isListedUser(u))
            .map((u) => ({ value: u.username, label: u.name || u.username }))
            .sort((a, b) => a.label.localeCompare(b.label));
        return CONTACT_LOOKUP_PRESET.filterFields.map((f) => (f.key === 'assignedTo' ? { ...f, options: owners } : f));
    }, [users]);

    // Pages of POST /api/contacts/query (filtered and sorted on the server), only while open. Under the contacts list
    // key, so contacts created or edited elsewhere show up without reopening.
    const server = useServerLookupModal('contacts', {
        open,
        spec: CONTACT_LOOKUP_PRESET.serverSpec,
        filterFields,
        lockedFilterValues: CONTACT_LOCKED_FILTERS,
        mapRow: toLookupRow,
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
            filterFields={filterFields}
            // Contacts still in their job only: Left Job is fixed at No.
            lockedFilterValues={CONTACT_LOCKED_FILTERS}
            createAction={{ label: 'Create Contact', onClick: () => window.open(ROUTES.CONTACT_NEW, '_blank', 'noopener') }}
        />
    );
}
