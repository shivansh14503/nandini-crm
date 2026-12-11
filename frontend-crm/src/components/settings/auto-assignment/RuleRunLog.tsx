'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Box, Button, Collapse, MenuItem, Skeleton, TextField, Typography } from '@mui/material';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import { AssignmentExplanation, personName } from '@/components/common/AssignmentExplanation';
import { RecordLink } from '@/components/common/RecordLink';
import { EmptyState, errorMessage, inputSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useRuleRuns } from '@/hooks/queries/useAutoAssignment';
import type { AssignmentRule, AutoAssignModule, DecisionOutcome, RuleRun } from '@/types/autoAssignment.types';
import { fmtInstant } from '@/utils/formats';
import { ASSIGNMENT_MODULE_TEXT, type AssignmentModuleText } from './assignmentModules';

const OUTCOME_LABELS: Record<DecisionOutcome, string> = { rule: 'By a rule', fallback: 'Fallback owner', creator: 'Kept by creator' };

const OUTCOME_SX: Record<DecisionOutcome, object> = {
    rule: { backgroundColor: 'var(--mui-palette-success-soft)', color: 'var(--mui-palette-success-main)', borderColor: 'var(--mui-palette-success-softBorder)' },
    fallback: { backgroundColor: 'var(--mui-palette-warning-soft)', color: 'var(--crm-amber-700)', borderColor: 'var(--mui-palette-warning-softBorder)' },
    creator: { backgroundColor: 'var(--mui-palette-background-subtle)', color: 'var(--mui-palette-text-secondary)', borderColor: 'var(--mui-palette-border-main)' },
};

const TRIGGER_LABELS: Record<string, string> = { UI: 'Form', IMPORT: 'Import', API: 'API', JOB: 'Background job' };

const smallText = { fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' } as const;

function RunRow({ run, text }: { run: RuleRun; text: AssignmentModuleText }) {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const href = text.href(run.entityId);
    const title = [run.entityCode, run.entityName].filter(Boolean).join(' · ') || `${text.title} ${run.entityId}`;
    const team = run.detail?.team ?? null;
    return (
        <Box component="li" sx={{ listStyle: 'none', p: 1.5, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)', minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, flexWrap: 'wrap' }}>
                <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <RecordLink href={href} onOpen={() => router.push(href)} sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-text-blue-700)', overflowWrap: 'anywhere' }}>
                            {title}
                        </RecordLink>
                        <Box component="span" sx={{ px: 1, py: 0.25, borderRadius: '999px', border: '1px solid', fontSize: '0.7rem', fontWeight: 700, ...OUTCOME_SX[run.outcome] }}>
                            {OUTCOME_LABELS[run.outcome]}
                        </Box>
                    </Box>
                    <Typography sx={{ ...smallText, mt: 0.5, color: 'var(--crm-slate-900)' }}>
                        {run.result ? (
                            <>
                                Assigned to <strong>{personName(run.result)}</strong>
                                {team ? ` in ${team}` : ''}
                            </>
                        ) : (
                            <>
                                Left in the queue of <strong>{team ?? 'its helpdesk team'}</strong>
                            </>
                        )}
                        {run.outcome === 'rule' ? ` by "${run.ruleName ?? 'deleted rule'}"` : ''}
                    </Typography>
                    <Typography sx={smallText}>
                        {fmtInstant(run.at)} · {TRIGGER_LABELS[run.trigger ?? ''] ?? run.trigger ?? 'Unknown source'} · by {personName(run.actor)}
                    </Typography>
                </Box>
                <Button
                    size="small"
                    variant="outlined"
                    onClick={() => setOpen((v) => !v)}
                    aria-expanded={open}
                    endIcon={<ExpandMoreRoundedIcon sx={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />}
                    sx={{ ...secondaryButtonSx, minHeight: 36 }}
                >
                    {open ? 'Hide details' : 'Why?'}
                </Button>
            </Box>
            <Collapse in={open} unmountOnExit>
                <Box sx={{ mt: 1.25, p: { xs: 1, md: 1.5 }, borderRadius: '10px', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                    <AssignmentExplanation
                        explanation={{
                            outcome: run.outcome,
                            username: run.result,
                            team,
                            ruleName: run.ruleName,
                            trials: run.detail?.trials ?? [],
                            businessOpen: run.detail?.businessOpen ?? null,
                            fallback: run.detail?.fallback ?? null,
                        }}
                    />
                </Box>
            </Collapse>
        </Box>
    );
}

/** F-05 run log: every assignment the rules made (newest first), filtered by rule and outcome, with the reasoning. */
export function RuleRunLog({ module, rules }: { module: AutoAssignModule; rules: readonly AssignmentRule[] }) {
    const [ruleId, setRuleId] = useState('');
    const [outcome, setOutcome] = useState<DecisionOutcome | ''>('');
    const runs = useRuleRuns({ module, ruleId: ruleId || undefined, outcome: outcome || undefined });
    const items = runs.data?.pages.flatMap((p) => p.items) ?? [];
    const text = ASSIGNMENT_MODULE_TEXT[module];

    return (
        <Box sx={{ ...surfaceSx, p: { xs: 1.5, md: 2 }, display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap', alignItems: 'center' }}>
                <Typography sx={{ flex: '1 1 200px', fontSize: '0.92rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Run log</Typography>
                <TextField select size="small" label="Rule" value={ruleId} onChange={(e) => setRuleId(e.target.value)} sx={{ ...inputSx, flex: '1 1 200px', maxWidth: { sm: 280 } }}>
                    <MenuItem value="">All rules</MenuItem>
                    {rules.map((r) => (
                        <MenuItem key={r.id} value={r.id}>
                            {r.name}
                        </MenuItem>
                    ))}
                </TextField>
                <TextField select size="small" label="Result" value={outcome} onChange={(e) => setOutcome(e.target.value as DecisionOutcome | '')} sx={{ ...inputSx, flex: '1 1 180px', maxWidth: { sm: 220 } }}>
                    <MenuItem value="">All results</MenuItem>
                    {(Object.keys(OUTCOME_LABELS) as DecisionOutcome[]).map((o) => (
                        <MenuItem key={o} value={o}>
                            {OUTCOME_LABELS[o]}
                        </MenuItem>
                    ))}
                </TextField>
            </Box>
            <Typography sx={smallText}>Entries are kept for 180 days.</Typography>
            {runs.isLoading ? (
                <Skeleton variant="rounded" height={160} />
            ) : runs.isError ? (
                <Alert severity="error">{errorMessage(runs.error, 'Could not load the run log.')}</Alert>
            ) : items.length === 0 ? (
                <EmptyState icon={<HistoryRoundedIcon sx={{ fontSize: 36 }} />} title="Nothing here yet" description={`Each ${text.one} the rules assign shows up here, with why it went where it did.`} />
            ) : (
                <>
                    <Box component="ul" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                        {items.map((run) => (
                            <RunRow key={run.id} run={run} text={text} />
                        ))}
                    </Box>
                    {runs.hasNextPage && (
                        <Button variant="outlined" sx={{ ...secondaryButtonSx, alignSelf: 'center', minHeight: 40 }} disabled={runs.isFetchingNextPage} onClick={() => void runs.fetchNextPage()}>
                            {runs.isFetchingNextPage ? 'Loading…' : 'Load more'}
                        </Button>
                    )}
                </>
            )}
        </Box>
    );
}
