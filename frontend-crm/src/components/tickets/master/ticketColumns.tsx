'use client';

import React, { useMemo } from 'react';
import { Box, Typography } from '@mui/material';
import ConfirmationNumberOutlinedIcon from '@mui/icons-material/ConfirmationNumberOutlined';
import { RecordLink } from '../../common/RecordLink';
import { documentNumberColumn, type DataTableColumn } from '../../common/DataTable';
import { ROUTES } from '@/config/constants';
import { findCrmUser } from '@/services/masterData.store';
import { isTicketOverdue, type Ticket } from '@/types/ticket.types';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { TicketPriorityPill, TicketStatusPill, formatTicketDue } from '../TicketBadges';
import { useNewTabLinkFields } from '@/components/common/LinkedRecordField';
import { SlaCell } from '@/components/sla/slaUi';
import { useBusinessNow } from '@/hooks/useNow';

const assigneeName = (username: string) => findCrmUser(username)?.name || username;

/** The Due Date, in red once it has passed. The cell tells the time itself, so that it changes on a page left open. */
function DueDateCell({ ticket }: { ticket: Ticket }) {
    const overdue = isTicketOverdue(ticket, useBusinessNow());
    return (
        <Box>
            <Typography sx={{ fontSize: '0.78rem', fontWeight: overdue ? 700 : 500, color: overdue ? 'var(--mui-palette-error-main)' : 'var(--crm-slate-600)' }}>
                {formatTicketDue(ticket.dueDate)}
            </Typography>
            {overdue && <Typography sx={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--mui-palette-error-main)' }}>Overdue</Typography>}
        </Box>
    );
}

/**
 * The Ticket table's columns (built-in ones; form-field columns are added by the table). Shared by the
 * module's list page and the related-records table in other records' drawers, so both offer the same columns.
 * `openRecord` runs on a plain click of the record link.
 */
export function useTicketColumns(openRecord: (record: Ticket) => void): DataTableColumn<Ticket>[] {
    // Linked-record fields whose Form Builder switch opens the record in a new tab (CRM-380).
    const newTab = useNewTabLinkFields('tickets');
    const showNumber = useShowRecordNumber();

    return useMemo(
        () => [
            ...(showNumber('ticket')
                ? [
                      documentNumberColumn<Ticket>({
                          id: 'ticketNumber',
                          label: 'TICKET NO.',
                          locked: true,
                          getNumber: (t) => t.ticketNumber,
                          getHref: (t) => ROUTES.TICKET_DETAIL(t.id),
                          onOpen: (t) => openRecord(t),
                      }),
                  ]
                : []),
            {
                id: 'ticketSubject',
                locked: true,
                label: 'TICKET SUBJECT',
                sortable: true,
                minWidth: 220,
                render: (t) => (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                        <ConfirmationNumberOutlinedIcon sx={{ fontSize: 16, color: 'var(--crm-text-blue-600)', flexShrink: 0 }} />
                        <RecordLink
                            href={ROUTES.TICKET_DETAIL(t.id)}
                            onOpen={() => openRecord(t)}
                            sx={{ fontSize: '0.8rem', fontWeight: 700, maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                        >
                            {t.ticketSubject || t.problemReported || '-'}
                        </RecordLink>
                    </Box>
                ),
            },
            {
                id: 'organizationName',
                label: 'ORGANIZATION NAME',
                sortable: true,
                minWidth: 200,
                render: (t) =>
                    t.organizationId && t.organizationName ? (
                        <RecordLink
                            href={ROUTES.ORGANIZATION_DETAIL(t.organizationId)} newTab={newTab.has('organizationName')}
                            sx={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                        >
                            {t.organizationName}
                        </RecordLink>
                    ) : (
                        <Typography noWrap sx={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--crm-slate-700)', maxWidth: 240 }}>
                            {t.organizationName || '-'}
                        </Typography>
                    ),
            },
            {
                id: 'contact',
                label: 'CONTACT',
                sortable: true,
                minWidth: 150,
                render: (t) => (
                    <Box>
                        {t.contactId && t.contact ? (
                            <RecordLink href={ROUTES.CONTACT_DETAIL(t.contactId)} newTab={newTab.has('contact')} sx={{ display: 'block', fontSize: '0.8rem', lineHeight: 1.3 }}>
                                {t.contact}
                            </RecordLink>
                        ) : (
                            <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-700)', lineHeight: 1.3 }}>{t.contact || '-'}</Typography>
                        )}
                        {t.contactNumber && <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-muted)' }}>{t.contactNumber}</Typography>}
                    </Box>
                ),
            },
            {
                id: 'ticketPriority',
                label: 'TICKET PRIORITY',
                sortable: true,
                minWidth: 100,
                render: (t) => <TicketPriorityPill priority={t.ticketPriority} />,
            },
            {
                id: 'ticketStatus',
                label: 'TICKET STATUS',
                sortable: true,
                minWidth: 140,
                render: (t) => <TicketStatusPill status={t.ticketStatus} />,
            },
            {
                id: 'natureOfCall',
                label: 'NATURE OF CALL',
                sortable: true,
                minWidth: 150,
                render: (t) => <Typography sx={{ fontSize: '0.78rem', color: 'var(--crm-slate-600)' }}>{t.natureOfCall || '-'}</Typography>,
            },
            {
                id: 'dueDate',
                label: 'DUE DATE',
                sortable: true,
                minWidth: 170,
                render: (t) => <DueDateCell ticket={t} />,
            },
            {
                // The SLA timer (AUT-04): time left on the clock still running; sorted by its due time.
                id: 'sla',
                label: 'SLA',
                sortable: true,
                minWidth: 150,
                render: (t) => <SlaCell sla={t.sla} />,
            },
            {
                id: 'team',
                label: 'HELPDESK TEAM',
                sortable: true,
                minWidth: 140,
                render: (t) => <Typography sx={{ fontSize: '0.78rem', color: 'var(--crm-slate-600)' }}>{t.team || '-'}</Typography>,
            },
            {
                id: 'assignedTo',
                label: 'ASSIGNED TO',
                sortable: true,
                minWidth: 140,
                render: (t) => (
                    <Typography sx={{ fontSize: '0.78rem', color: 'var(--crm-slate-600)' }}>{assigneeName(t.assignedTo) || (t.teamId ? 'Unassigned' : '-')}</Typography>
                ),
            },
        ],
        [showNumber, openRecord, newTab]
    );
}
