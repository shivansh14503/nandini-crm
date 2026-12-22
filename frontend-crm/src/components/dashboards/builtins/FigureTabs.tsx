'use client';

import React from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import { CountUp } from '@/components/common/motion/CountUp';
import { fmtCount } from '@/utils/formats';

/**
 * Figures side by side that pick what the list below them shows (Needs attention, Contract renewals; CRM-670): a
 * number, what it counts, and one line more. They wrap on a narrow card instead of scrolling.
 */

export interface FigureTab<K extends string> {
    key: K;
    label: string;
    count: number;
    /** One line under the label; none without one. */
    detail?: string;
    /** The colour of the number while there is something to count; default the text's own. */
    color?: string;
}

export function FigureTabs<K extends string>({ tabs, selected, onSelect, label }: { tabs: FigureTab<K>[]; selected: K; onSelect: (key: K) => void; label: string }) {
    // An even number folds in pairs on a narrow card, so none is left alone on a row.
    const tileWidth = tabs.length % 2 === 0 ? 136 : 112;
    return (
        <Box role="group" aria-label={label} sx={{ display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(${tileWidth}px, 1fr))`, gap: 1, minWidth: 0 }}>
            {tabs.map((tab) => {
                const active = tab.key === selected;
                return (
                    <ButtonBase
                        key={tab.key}
                        aria-pressed={active}
                        onClick={() => onSelect(tab.key)}
                        sx={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'flex-start',
                            justifyContent: 'flex-start',
                            textAlign: 'left',
                            minWidth: 0,
                            px: 1.25,
                            py: 1,
                            borderRadius: '10px',
                            border: '1px solid',
                            borderColor: active ? 'var(--mui-palette-primary-softBorder)' : 'var(--mui-palette-border-main)',
                            backgroundColor: active ? 'var(--mui-palette-primary-soft)' : 'var(--mui-palette-background-paper)',
                            transition: 'all 0.15s ease',
                            '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)' },
                            '&:focus-visible': { boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.22)' },
                        }}
                    >
                        <Typography
                            component="span"
                            sx={{ fontSize: '1.35rem', fontWeight: 800, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums', color: tab.count === 0 ? 'var(--mui-palette-text-muted)' : (tab.color ?? 'var(--crm-slate-900)') }}
                        >
                            <CountUp value={tab.count} format={fmtCount} />
                        </Typography>
                        <Typography component="span" sx={{ fontSize: '0.76rem', fontWeight: 600, color: active ? 'var(--crm-text-blue-900)' : 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                            {tab.label}
                        </Typography>
                        {tab.detail && (
                            <Typography component="span" sx={{ fontSize: '0.72rem', fontVariantNumeric: 'tabular-nums', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                                {tab.detail}
                            </Typography>
                        )}
                    </ButtonBase>
                );
            })}
        </Box>
    );
}
