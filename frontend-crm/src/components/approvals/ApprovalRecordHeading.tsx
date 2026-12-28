'use client';

import React from 'react';
import { Box, Typography } from '@mui/material';
import { RecordLink } from '@/components/common/RecordLink';
import { getModuleColor, moduleForPath } from '@/theme/moduleColors';
import type { ApprovalRequest } from '@/types/approval.types';

export const recordHeadingSx = { fontSize: '1.2rem', lineHeight: 1.35, fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' } as const;

interface ApprovalRecordHeadingProps {
    request: Pick<ApprovalRequest, 'recordLabel' | 'recordHref' | 'recordType'>;
    /** The popup's title; without it the heading is a card's, a size smaller. */
    titleId?: string;
}

/** The record a request is about: its name large, with its type and its number, which opens it in a new tab. */
export function ApprovalRecordHeading({ request, titleId }: ApprovalRecordHeadingProps) {
    // "NIPL/OP/26-27/0022 · KOLNS ENTERPRISES"; a record without a number is its name alone.
    const [code, ...rest] = request.recordLabel.split(' · ');
    const name = rest.join(' · ');
    const moduleKey = moduleForPath(request.recordHref);
    const color = moduleKey ? getModuleColor(moduleKey) : null;
    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography id={titleId} component={titleId ? 'h2' : 'h3'} sx={titleId ? recordHeadingSx : { ...recordHeadingSx, fontSize: '1.05rem' }}>
                {name || code}
            </Typography>
            <Box sx={{ mt: 0.5, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', minWidth: 0 }}>
                <Box
                    component="span"
                    sx={{
                        px: 1,
                        py: '1px',
                        borderRadius: '6px',
                        border: '1px solid',
                        borderColor: color?.border ?? 'var(--mui-palette-border-main)',
                        backgroundColor: color?.soft ?? 'var(--mui-palette-background-subtle)',
                        color: color?.text ?? 'var(--mui-palette-text-secondary)',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                    }}
                >
                    {request.recordType}
                </Box>
                <RecordLink href={request.recordHref} newTab sx={{ fontSize: '0.82rem', fontWeight: 600, overflowWrap: 'anywhere' }}>
                    {name ? code : `Open ${request.recordType.toLowerCase()}`}
                </RecordLink>
            </Box>
        </Box>
    );
}
