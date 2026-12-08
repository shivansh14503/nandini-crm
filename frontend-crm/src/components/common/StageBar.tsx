'use client';

import React, { useMemo } from 'react';
import { Box, Tooltip, Typography } from '@mui/material';
import { useFormConfigs } from '@/hooks/queries/useFormConfigs';
import { FORECAST_LABELS, findStage, OUTCOME_LABELS, STAGE_FIELDS, type ResolvedStage, type StageModule } from '@/lib/stage-settings/stageSettings';
import { stageConfig } from '@/utils/stageSettings';

const segmentSx = {
    flex: '1 0 auto',
    minWidth: 76,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    px: 1.25,
    py: 0.6,
    fontSize: '0.7rem',
    fontWeight: 700,
    lineHeight: 1.2,
    textAlign: 'center',
    whiteSpace: 'nowrap',
    border: '1px solid',
    cursor: 'default',
    '&:first-of-type': { borderTopLeftRadius: '8px', borderBottomLeftRadius: '8px' },
    '&:last-of-type': { borderTopRightRadius: '8px', borderBottomRightRadius: '8px' },
} as const;

const TONES = {
    past: { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)', borderColor: 'var(--mui-palette-primary-softBorder)' },
    current: { color: '#ffffff', backgroundColor: 'var(--crm-fill-blue-600)', borderColor: 'var(--crm-fill-blue-600)' },
    future: { color: 'var(--mui-palette-text-secondary)', backgroundColor: 'var(--mui-palette-background-subtle)', borderColor: 'var(--mui-palette-border-main)' },
    won: { color: 'var(--mui-palette-success-main)', backgroundColor: 'var(--mui-palette-success-soft)', borderColor: 'var(--mui-palette-success-softBorder)' },
    lost: { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
    closed: { color: 'var(--crm-slate-700)', backgroundColor: 'var(--mui-palette-background-hover)', borderColor: 'var(--mui-palette-border-strong)' },
} as const;

const describe = (stage: ResolvedStage) =>
    `${stage.label}: ${stage.probability === null ? 'no probability set' : `${stage.probability}% probability`}, forecast ${FORECAST_LABELS[stage.forecast]}`;

/**
 * A record's stage bar (CUS-01): the open stages of its stage dropdown in order (those before the current one filled
 * in), then where the record ended up once it is closed. Shows the current stage's probability and forecast category
 * (Form Builder › Stage Settings). Display only: the stage is changed on the form.
 */
export function StageBar({ module, value }: { module: StageModule; value: string | null | undefined }) {
    const configs = useFormConfigs();
    const stages = useMemo(() => (configs ? stageConfig(configs, module).stages : []), [configs, module]);
    const current = findStage(stages, value);
    const open = stages.filter((s) => s.outcome === 'open');
    if (open.length === 0 && !current) return null;
    const currentIndex = current?.outcome === 'open' ? open.findIndex((s) => s.id === current.id) : current ? open.length : -1;
    const closed = current && current.outcome !== 'open' ? (current as ResolvedStage & { outcome: 'won' | 'lost' | 'closed' }) : null;
    const fieldLabel = STAGE_FIELDS[module].label;

    return (
        <Box sx={{ minWidth: 0 }}>
            <Box role="list" aria-label={`${fieldLabel} progress`} sx={{ display: 'flex', overflowX: 'auto', pb: 0.25, '& > *:not(:first-of-type)': { ml: '-1px' } }}>
                {open.map((stage, index) => {
                    const state = index < currentIndex ? 'past' : index === currentIndex ? 'current' : 'future';
                    return (
                        <Tooltip key={stage.id} title={describe(stage)} arrow disableInteractive enterTouchDelay={0}>
                            <Box role="listitem" aria-current={state === 'current' ? 'step' : undefined} tabIndex={0} sx={{ ...segmentSx, ...TONES[state] }}>
                                {stage.label}
                            </Box>
                        </Tooltip>
                    );
                })}
                <Tooltip title={closed ? describe(closed) : 'Closed stages'} arrow disableInteractive enterTouchDelay={0}>
                    <Box role="listitem" aria-current={closed ? 'step' : undefined} tabIndex={0} sx={{ ...segmentSx, ...TONES[closed ? closed.outcome : 'future'] }}>
                        {closed ? closed.label : 'Closed'}
                    </Box>
                </Tooltip>
            </Box>
            <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)', mt: 0.5 }}>
                {current
                    ? `${current.outcome === 'open' ? '' : `${OUTCOME_LABELS[current.outcome]} · `}${current.probability === null ? 'No probability set' : `${current.probability}% probability`} · Forecast ${FORECAST_LABELS[current.forecast]}`
                    : value
                      ? `${fieldLabel} ${value} is no longer an option.`
                      : `No ${fieldLabel} yet.`}
            </Typography>
        </Box>
    );
}
