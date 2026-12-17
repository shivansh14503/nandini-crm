'use client';

import React from 'react';
import Link from 'next/link';
import { Box, Button, Drawer, IconButton, Typography, useMediaQuery, useTheme } from '@mui/material';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { hintSx } from '@/components/reports/reportUi';
import type { MyDaySection } from '@/types/dashboard.types';
import { fmtCount, fmtLongDay } from '@/utils/formats';
import { MyDayRows } from './MyDayRows';
import { MY_DAY_META, tileHint } from './myDayUi';

/**
 * The list behind a My Day tile (CRM-594): a panel on the right (a bottom sheet on a phone) with the section's rows
 * and a link to the page that lists them all.
 */
export function MyDayDrawer({ section, today, onClose }: { section: MyDaySection | null; today: string; onClose: () => void }) {
    const theme = useTheme();
    const isPhone = useMediaQuery(theme.breakpoints.down('sm'));
    const meta = section ? MY_DAY_META[section.key] : null;
    return (
        <Drawer
            anchor={isPhone ? 'bottom' : 'right'}
            open={Boolean(section)}
            onClose={onClose}
            slotProps={{
                paper: {
                    sx: {
                        width: isPhone ? '100%' : 'min(440px, calc(100vw - 32px))',
                        maxHeight: isPhone ? '85dvh' : '100%',
                        borderRadius: isPhone ? '16px 16px 0 0' : 0,
                        backgroundColor: 'var(--mui-palette-background-paper)',
                        backgroundImage: 'none',
                        display: 'flex',
                        flexDirection: 'column',
                    },
                },
            }}
        >
            {section && meta && (
                <>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 2, py: 1.5, borderBottom: '1px solid var(--mui-palette-border-light)' }}>
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                            <Typography component="h2" sx={{ fontWeight: 800, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>
                                {meta.label}
                                <Box component="span" sx={{ ml: 1, fontWeight: 700, color: 'var(--mui-palette-text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                                    {fmtCount(section.count)}
                                </Box>
                            </Typography>
                            <Typography sx={hintSx}>
                                {fmtLongDay(today)} · {tileHint(section, today)}
                            </Typography>
                        </Box>
                        <IconButton
                            onClick={onClose}
                            aria-label="Close"
                            sx={{
                                width: 40,
                                height: 40,
                                borderRadius: '8px',
                                color: 'var(--mui-palette-text-secondary)',
                                '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' },
                            }}
                        >
                            <CloseRoundedIcon />
                        </IconButton>
                    </Box>
                    <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', p: 1, display: 'flex', flexDirection: 'column' }}>
                        <MyDayRows section={section} today={today} />
                    </Box>
                    <Box sx={{ px: 2, py: 1.5, borderTop: '1px solid var(--mui-palette-border-light)', display: 'flex', justifyContent: 'flex-end' }}>
                        <Button component={Link} href={meta.allHref(today)} variant="outlined" endIcon={<ArrowForwardRoundedIcon sx={{ fontSize: 16 }} />} sx={{ ...secondaryButtonSx, minHeight: 40, flex: { xs: 1, sm: 'none' } }}>
                            {meta.allLabel}
                        </Button>
                    </Box>
                </>
            )}
        </Drawer>
    );
}
