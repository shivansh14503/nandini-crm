'use client';

import React from 'react';
import Link from 'next/link';
import { Badge, Box, Tooltip } from '@mui/material';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { useApprovalSummary } from '@/hooks/queries/useApprovals';

/**
 * Navbar button to the Approvals page with the number of requests waiting for the reader (AUT-03). Shown while
 * approvals are on, or while something still waits for the reader.
 */
export function ApprovalsNavButton() {
    const { user } = useAuth();
    const summary = useApprovalSummary(Boolean(user));
    const waiting = summary.data?.waiting ?? 0;
    if (!summary.data || (!summary.data.enabled && waiting === 0)) return null;

    return (
        <Tooltip title="Approvals">
            <Box
                component={Link}
                href={ROUTES.APPROVALS}
                aria-label={waiting > 0 ? `Approvals, ${waiting} waiting for you` : 'Approvals'}
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 36,
                    height: 36,
                    flexShrink: 0,
                    borderRadius: '8px',
                    border: '1px solid transparent',
                    color: 'var(--crm-gray-500)',
                    transition: 'all 0.15s ease',
                    '&:hover': {
                        backgroundColor: 'var(--mui-palette-primary-soft)',
                        borderColor: 'var(--mui-palette-primary-softBorder)',
                        color: 'var(--mui-palette-primary-main)',
                    },
                    '&:focus-visible': { outline: 'none', boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.22)' },
                }}
            >
                <Badge
                    badgeContent={waiting}
                    max={99}
                    invisible={waiting === 0}
                    sx={{
                        '& .MuiBadge-badge': {
                            backgroundColor: 'var(--crm-fill-blue-600)',
                            color: '#ffffff',
                            fontSize: '0.6rem',
                            fontWeight: 700,
                            minWidth: 16,
                            height: 16,
                            padding: '0 4px',
                            boxShadow: '0 0 0 2px var(--mui-palette-background-paper)',
                        },
                    }}
                >
                    <FactCheckOutlinedIcon sx={{ fontSize: 20, color: 'inherit' }} />
                </Badge>
            </Box>
        </Tooltip>
    );
}
