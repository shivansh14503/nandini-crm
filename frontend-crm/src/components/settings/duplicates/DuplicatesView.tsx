'use client';

import React, { useState } from 'react';
import { Box, Typography } from '@mui/material';
import JoinInnerOutlinedIcon from '@mui/icons-material/JoinInnerOutlined';
import { DuplicateFinderView } from '@/components/record-merge/DuplicateFinderView';
import { PillTabs, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { DismissedDuplicates } from './DismissedDuplicates';

type DuplicatesTab = 'groups' | 'dismissed';

const TABS: { key: DuplicatesTab; label: string }[] = [
    { key: 'groups', label: 'Groups' },
    { key: 'dismissed', label: 'Dismissed' },
];

/**
 * Admin › Data › Duplicates (DAT-02, Jira CRM-260): every group of leads, contacts and organizations that share a
 * value under a duplicate rule (Groups), and what was marked "Not duplicates" or ignored (Dismissed). Merging and the
 * merge History tab come with DAT-02 PR 3.
 */
export function DuplicatesView() {
    const [tab, setTab] = useState<DuplicatesTab>('groups');
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, pb: 2 }}>
            <Box sx={{ ...surfaceSx, p: { xs: 2, md: 2.5 }, display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
                <Box
                    sx={{
                        width: 40,
                        height: 40,
                        borderRadius: '10px',
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: 'var(--mui-palette-primary-soft)',
                        border: '1px solid var(--mui-palette-primary-softBorder)',
                        color: 'var(--crm-text-blue-600)',
                    }}
                >
                    <JoinInnerOutlinedIcon />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                    <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)' }}>
                        Duplicates
                    </Typography>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25, lineHeight: 1.55 }}>
                        Leads, contacts and organizations that share a mobile number, email, GSTIN, PAN or company name under your duplicate rules. Review
                        each group, mark the records that are different as not duplicates, and ignore placeholder values such as a reception number.
                    </Typography>
                </Box>
            </Box>

            <PillTabs items={TABS} value={tab} onChange={setTab} />

            {tab === 'groups' ? <DuplicateFinderView /> : <DismissedDuplicates />}
        </Box>
    );
}
