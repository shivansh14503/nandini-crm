'use client';

import React, { useEffect } from 'react';
import { useContact, useLead, useOrganization } from '@/hooks/queries';
import { isRecordMerged } from '@/services/recordMerge.service';
import type { FinderModule } from '@/types/duplicates.types';
import { lazyOnOpen } from '@/components/common/lazyOnOpen';

// Each drawer's code is fetched the first time a record of its module is opened here: see lazyOnOpen.
const LeadDetailDrawer = lazyOnOpen(() => import('@/components/leads/LeadDetailDrawer').then((m) => m.LeadDetailDrawer));
const ContactDetailDrawer = lazyOnOpen(() => import('@/components/contacts/ContactDetailDrawer').then((m) => m.ContactDetailDrawer));
const OrganizationDetailDrawer = lazyOnOpen(() => import('@/components/organizations/OrganizationDetailDrawer').then((m) => m.OrganizationDetailDrawer));

/** Called once when the record can't be shown: `gone` = it no longer exists (deleted or merged), else the load failed. */
type OnUnavailable = (gone: boolean) => void;

interface FinderRecordDrawerProps {
    record: { module: FinderModule; id: string } | null;
    onClose: () => void;
    onUnavailable: OnUnavailable;
}

/**
 * A group member opened from the duplicate finder: the record is loaded by id, then shown in its module's drawer, so
 * the finder (and the groups loaded with "Load more") stays where it was. A record that no longer loads (deleted or
 * merged since the page was loaded, or a failed request) is reported through `onUnavailable` instead of doing nothing.
 */
export function FinderRecordDrawer({ record, onClose, onUnavailable }: FinderRecordDrawerProps) {
    if (!record) return null;
    if (record.module === 'leads') return <LeadDrawer id={record.id} onClose={onClose} onUnavailable={onUnavailable} />;
    if (record.module === 'contacts') return <ContactDrawer id={record.id} onClose={onClose} onUnavailable={onUnavailable} />;
    return <OrganizationDrawer id={record.id} onClose={onClose} onUnavailable={onUnavailable} />;
}

/** Reports a record that resolved to `null` (404), was merged away (404 RECORD_MERGED) or failed to load, once its request has settled. */
function useReportUnavailable(query: { data: unknown; error: unknown; isError: boolean; isFetching: boolean }, onUnavailable: OnUnavailable) {
    const gone = query.data === null || isRecordMerged(query.error);
    const failed = query.isError && !query.data && !gone;
    useEffect(() => {
        if (!query.isFetching && (gone || failed)) onUnavailable(gone);
    }, [gone, failed, query.isFetching, onUnavailable]);
}

function LeadDrawer({ id, onClose, onUnavailable }: { id: string; onClose: () => void; onUnavailable: OnUnavailable }) {
    const query = useLead(id);
    useReportUnavailable(query, onUnavailable);
    return <LeadDetailDrawer lead={query.data ?? null} open={Boolean(query.data)} onClose={onClose} />;
}

function ContactDrawer({ id, onClose, onUnavailable }: { id: string; onClose: () => void; onUnavailable: OnUnavailable }) {
    const query = useContact(id);
    useReportUnavailable(query, onUnavailable);
    return <ContactDetailDrawer contact={query.data ?? null} open={Boolean(query.data)} onClose={onClose} />;
}

function OrganizationDrawer({ id, onClose, onUnavailable }: { id: string; onClose: () => void; onUnavailable: OnUnavailable }) {
    const query = useOrganization(id);
    useReportUnavailable(query, onUnavailable);
    return <OrganizationDetailDrawer organization={query.data ?? null} open={Boolean(query.data)} onClose={onClose} />;
}
