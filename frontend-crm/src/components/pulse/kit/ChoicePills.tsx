'use client';

import { Box } from '@mui/material';
import { dash, focusRing, HOVER, plainButton, tint, tnum } from '@/components/dashboards/kit/dash';
import { fmtCount } from '@/utils/formats';

export interface ChoicePillsProps<K extends string> {
    /** What is being picked, for screen readers. */
    label: string;
    choices: readonly { key: K; label: string; /** How many there are of it. */ count?: number }[];
    value: K;
    onChange: (key: K) => void;
}

/** What a list is narrowed to, as a row of pills. */
export function ChoicePills<K extends string>({ label, choices, value, onChange }: ChoicePillsProps<K>) {
    return (
        <Box role="group" aria-label={label} sx={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {choices.map((choice) => {
                const on = choice.key === value;
                return (
                    <Box
                        key={choice.key}
                        component="button"
                        type="button"
                        aria-pressed={on}
                        onClick={() => onChange(choice.key)}
                        sx={{
                            ...plainButton,
                            minHeight: 28,
                            px: '11px',
                            borderRadius: '99px',
                            border: `1px solid ${on ? 'var(--mui-palette-primary-softBorder)' : dash.lineStrong}`,
                            backgroundColor: on ? 'var(--mui-palette-primary-soft)' : dash.card,
                            color: on ? 'var(--crm-text-blue-900)' : dash.ink2,
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            whiteSpace: 'nowrap',
                            transition: `background-color ${HOVER}, color ${HOVER}`,
                            '&:hover': { backgroundColor: tint(dash.accent, 9), color: 'var(--crm-text-blue-700)' },
                            '@media (pointer: coarse)': { minHeight: 36 },
                            ...focusRing,
                        }}
                    >
                        {choice.label}
                        {choice.count !== undefined && <Box component="span" sx={{ ml: '7px', fontWeight: 700, color: on ? 'inherit' : dash.ink, ...tnum }}>{fmtCount(choice.count)}</Box>}
                    </Box>
                );
            })}
        </Box>
    );
}
