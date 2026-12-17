'use client';

import React from 'react';
import { Box, Typography } from '@mui/material';
import { surfaceSx } from '@/components/settings/form-customization/builderUi';

/**
 * An admin page's header card (CRM-587): icon tile, title, description and the page's actions on the right. The text
 * takes the room left over, so the actions stay on the title's row on laptops and desktops; on phones and tablets they
 * wrap to a row below, still right-aligned. Page-level Save / Cancel go here through `SaveActions`.
 */
export function AdminPageHeader({
    icon,
    title,
    description,
    actions,
    titleComponent = 'h1',
}: {
    icon?: React.ReactNode;
    title: React.ReactNode;
    description?: React.ReactNode;
    actions?: React.ReactNode;
    titleComponent?: 'h1' | 'h2';
}) {
    return (
        <Box sx={{ ...surfaceSx, p: { xs: 2, md: 2.5 }, display: 'flex', flexWrap: { xs: 'wrap', md: 'nowrap' }, alignItems: 'center', gap: 2, minWidth: 0 }}>
            {icon && (
                <Box
                    aria-hidden
                    sx={{
                        width: 40,
                        height: 40,
                        borderRadius: '10px',
                        backgroundColor: 'var(--mui-palette-primary-soft)',
                        border: '1px solid var(--mui-palette-primary-softBorder)',
                        color: 'var(--crm-text-blue-600)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        alignSelf: { xs: 'flex-start', md: 'center' },
                    }}
                >
                    {icon}
                </Box>
            )}
            <Box sx={{ flex: '1 1 0%', minWidth: 0, flexBasis: { xs: icon ? 'calc(100% - 56px)' : '100%', md: 0 } }}>
                <Typography
                    component={titleComponent}
                    sx={{ fontWeight: 700, fontSize: titleComponent === 'h1' ? '1.1rem' : '0.95rem', color: 'var(--crm-slate-900)' }}
                >
                    {title}
                </Typography>
                {description && (
                    <Typography component="div" sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25, overflowWrap: 'anywhere' }}>
                        {description}
                    </Typography>
                )}
            </Box>
            {actions && (
                <Box sx={{ display: 'flex', justifyContent: 'flex-end', flexShrink: 0, ml: 'auto', width: { xs: '100%', md: 'auto' }, maxWidth: '100%' }}>
                    {actions}
                </Box>
            )}
        </Box>
    );
}
