'use client';

import React, { useMemo } from 'react';
import { Typography } from '@mui/material';
import { RecordLink } from '../common/RecordLink';
import { documentNumberColumn, type DataTableColumn } from '../common/DataTable';
import { ROUTES } from '@/config/constants';
import { findCrmUser } from '@/services/masterData.store';
import type { DevelopmentProject } from '@/types/developmentProject.types';
import { formatDateTime } from '@/utils/date';
import { fmtDayOrRaw, fmtMoney } from '@/utils/formats';
import type { CsvColumn } from '@/utils/csvExport';
import { exportDate, exportDateTime, exportMoney, exportUser } from '@/utils/exportCells';
import { DevProjectStatusPill } from './devProjectBadges';
import { useNewTabLinkFields } from '@/components/common/LinkedRecordField';

const userName = (username: string | undefined) => (username ? findCrmUser(username)?.name || username : '');

/** ₹ without decimals in the company number grouping; '-' when no amount is set. */
const formatAmount = (value: string) => {
    const amount = value ? Number(value) : NaN;
    if (!Number.isFinite(amount)) return '-';
    return fmtMoney(amount, { maxDecimals: 0 });
};

const plainCellSx = { fontSize: '0.78rem', color: 'var(--crm-slate-600)' } as const;
const linkCellSx = { display: 'block', fontSize: '0.8rem', fontWeight: 600, maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const;
const textCellSx = { fontSize: '0.8rem', fontWeight: 600, color: 'var(--crm-slate-700)', maxWidth: 240 } as const;

/**
 * The Development Projects table's columns (built-in ones; form-field columns are added by the table). The project
 * number is always shown. `openRecord` runs on a plain click of the record link.
 */
export function useDevelopmentProjectColumns(openRecord: (record: DevelopmentProject) => void): DataTableColumn<DevelopmentProject>[] {
    // Linked-record fields whose Form Builder switch opens the record in a new tab (CRM-380).
    const newTab = useNewTabLinkFields('development-projects');
    return useMemo(
        () => [
            documentNumberColumn<DevelopmentProject>({
                id: 'projectNumber',
                label: 'PROJECT ID',
                getNumber: (p) => p.projectNumber,
                getHref: (p) => ROUTES.DEVELOPMENT_PROJECT_DETAIL(p.id),
                onOpen: (p) => openRecord(p),
            }),
            {
                id: 'organizationName',
                locked: true,
                label: 'ORGANIZATION NAME',
                sortable: true,
                minWidth: 200,
                render: (p) => (
                    <RecordLink href={ROUTES.DEVELOPMENT_PROJECT_DETAIL(p.id)} onOpen={() => openRecord(p)} sx={{ ...linkCellSx, fontWeight: 700 }}>
                        {p.organizationName || '-'}
                    </RecordLink>
                ),
            },
            {
                id: 'status',
                label: 'STATUS',
                sortable: true,
                minWidth: 170,
                render: (p) => <DevProjectStatusPill status={p.status} />,
            },
            {
                id: 'assignedTo',
                label: 'DEVELOPER',
                sortable: true,
                minWidth: 150,
                render: (p) => <Typography sx={plainCellSx}>{userName(p.assignedTo) || '-'}</Typography>,
            },
            {
                id: 'contact',
                label: 'CONTACT PERSON',
                sortable: true,
                minWidth: 160,
                render: (p) =>
                    p.contactId && p.contact ? (
                        <RecordLink href={ROUTES.CONTACT_DETAIL(p.contactId)} newTab={newTab.has('contact')} sx={linkCellSx}>
                            {p.contact}
                        </RecordLink>
                    ) : (
                        <Typography noWrap sx={textCellSx}>
                            {p.contact || '-'}
                        </Typography>
                    ),
            },
            {
                id: 'expectedCloseDate',
                label: 'EXPECTED CLOSE DATE',
                sortable: true,
                minWidth: 130,
                render: (p) => <Typography sx={plainCellSx}>{fmtDayOrRaw(p.expectedCloseDate) || '-'}</Typography>,
            },
            {
                id: 'projectAmount',
                label: 'PROJECT AMOUNT',
                sortable: true,
                align: 'right',
                minWidth: 140,
                render: (p) => <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>{formatAmount(p.projectAmount)}</Typography>,
            },
            {
                id: 'tallyRelease',
                label: 'TALLY RELEASE',
                sortable: true,
                minWidth: 140,
                render: (p) => <Typography sx={plainCellSx}>{p.tallyRelease || '-'}</Typography>,
            },
            {
                id: 'createdAt',
                label: 'DATE CREATED',
                sortable: true,
                minWidth: 170,
                render: (p) => <Typography sx={plainCellSx}>{formatDateTime(p.createdAt) || '-'}</Typography>,
            },
            {
                id: 'createdBy',
                label: 'CREATED BY',
                sortable: true,
                minWidth: 140,
                render: (p) => <Typography sx={plainCellSx}>{userName(p.createdBy) || '-'}</Typography>,
            },
        ],
        [openRecord, newTab]
    );
}

/**
 * Columns of the browser CSV (a fallback; the list exports through the server): the table's columns in the same
 * order, then the other project fields with their form labels, in the fixed export formats (`utils/exportCells`).
 */
export function developmentProjectCsvColumns(): CsvColumn<DevelopmentProject>[] {
    return [
        { header: 'Project ID', value: (p) => p.projectNumber },
        { header: 'Organization', value: (p) => p.organizationName },
        { header: 'Status', value: (p) => p.status },
        { header: 'Developer', value: (p) => exportUser(p.assignedTo) },
        { header: 'Contact Person', value: (p) => p.contact },
        { header: 'Expected Close Date', value: (p) => exportDate(p.expectedCloseDate) },
        { header: 'Project Amount', value: (p) => exportMoney(p.projectAmount) },
        { header: 'Tally Release', value: (p) => p.tallyRelease },
        { header: 'Date Created', value: (p) => exportDateTime(p.createdAt) },
        { header: 'Created By', value: (p) => exportUser(p.createdBy) },
        { header: 'Contact Number', value: (p) => p.contactNumber },
        { header: 'Contact Email', value: (p) => p.contactEmail },
        { header: 'Tally Serial No', value: (p) => p.tallySerialNo },
        { header: 'Advance Received', value: (p) => p.advanceReceived },
        { header: 'Advance Amount', value: (p) => exportMoney(p.advanceAmount) },
        { header: 'Balance Due', value: (p) => exportMoney(p.balanceDue) },
        { header: 'Customization Requirement Checklist', value: (p) => p.requirements.map((r, i) => `${i + 1}. ${r.text}`).join('\n') },
        { header: 'Requirement Notes', value: (p) => p.requirementNotes },
    ];
}
