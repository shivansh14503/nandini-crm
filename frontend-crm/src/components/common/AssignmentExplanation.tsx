'use client';

import React from 'react';
import { Box, Typography } from '@mui/material';
import CheckCircleOutlineRoundedIcon from '@mui/icons-material/CheckCircleOutlineRounded';
import HighlightOffRoundedIcon from '@mui/icons-material/HighlightOffRounded';
import { findCrmUser } from '@/services/masterData.store';
import { ASSIGN_METHOD_LABELS, type AssignmentExplanation as Explanation, type PassOverReason, type RuleTrial, type TrialOutcome } from '@/types/autoAssignment.types';

/** A username as the person's name. */
export const personName = (username: string | null | undefined) => (username ? findCrmUser(username)?.name || username : 'nobody');

const REASONS: Record<PassOverReason, string> = { inactive: 'inactive', out_of_office: 'out of office', unknown: 'no such user' };

const OUTCOME: Record<TrialOutcome, { label: string; tone: 'ok' | 'muted' | 'warn' }> = {
    picked: { label: 'Picked the owner', tone: 'ok' },
    not_matched: { label: 'Conditions not met', tone: 'muted' },
    inactive: { label: 'Rule is off', tone: 'muted' },
    closed_hours: { label: 'Skipped: outside business hours', tone: 'muted' },
    nobody_available: { label: 'Nobody available', tone: 'warn' },
    no_team: { label: 'Its helpdesk team is gone', tone: 'warn' },
};

const QUEUED = { label: 'Sent to the team’s queue', tone: 'ok' } as const;

const TONE_SX = {
    ok: { backgroundColor: 'var(--mui-palette-success-soft)', color: 'var(--mui-palette-success-main)', borderColor: 'var(--mui-palette-success-softBorder)' },
    muted: { backgroundColor: 'var(--mui-palette-background-subtle)', color: 'var(--mui-palette-text-secondary)', borderColor: 'var(--mui-palette-border-main)' },
    warn: { backgroundColor: 'var(--mui-palette-warning-soft)', color: 'var(--crm-amber-700)', borderColor: 'var(--mui-palette-warning-softBorder)' },
} as const;

/** One sentence: who got the record and why. */
export function explanationHeadline(e: Pick<Explanation, 'outcome' | 'username' | 'ruleName' | 'fallback' | 'team'>, verb: 'was' | 'would be' = 'was'): string {
    const who = personName(e.username);
    if (e.outcome === 'rule') {
        const rule = `by the rule "${e.ruleName ?? 'deleted rule'}"`;
        // A ticket rule can leave the ticket in its helpdesk team's queue, with nobody on it yet.
        if (!e.username && e.team) return `${verb === 'was' ? 'Left' : 'Would be left'} in the queue of ${e.team} ${rule}.`;
        return `${verb === 'was' ? 'Assigned' : 'Would be assigned'} to ${who}${e.team ? ` in ${e.team}` : ''} ${rule}.`;
    }
    if (e.outcome === 'fallback') return `No rule picked anyone, so it ${verb} given to the fallback owner, ${who}.`;
    const fallbackNote = e.fallback && !e.fallback.used ? ` The fallback owner, ${personName(e.fallback.username)}, is ${REASONS[e.fallback.reason ?? 'inactive']}.` : '';
    return `No rule picked anyone, so it ${verb === 'was' ? 'stayed' : 'would stay'} with the person who created it, ${who}.${fallbackNote}`;
}

function TrialRow({ trial, index }: { trial: RuleTrial; index: number }) {
    // A ticket rule that leaves the ticket in its team's queue picks nobody.
    const outcome = trial.outcome === 'picked' && !trial.picked ? QUEUED : OUTCOME[trial.outcome];
    const passed = trial.passedOver ?? [];
    return (
        <Box component="li" sx={{ listStyle: 'none', p: 1.25, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)', minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere', flex: '1 1 160px', minWidth: 0 }}>
                    {index + 1}. {trial.name}
                </Typography>
                <Box component="span" sx={{ px: 1, py: 0.25, borderRadius: '999px', border: '1px solid', fontSize: '0.7rem', fontWeight: 700, ...TONE_SX[outcome.tone] }}>
                    {outcome.label}
                </Box>
            </Box>
            {trial.matchesAll && <Typography sx={{ mt: 0.5, fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)' }}>No conditions: takes every record.</Typography>}
            {trial.conditions.length > 0 && (
                <Box component="ul" sx={{ m: 0, mt: 0.75, p: 0, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
                    {trial.conditions.map((c, i) => (
                        <Box component="li" key={i} sx={{ listStyle: 'none', display: 'flex', alignItems: 'flex-start', gap: 0.75 }}>
                            {c.matched ? (
                                <CheckCircleOutlineRoundedIcon sx={{ fontSize: 16, mt: '2px', color: 'var(--mui-palette-success-main)' }} aria-label="Met" />
                            ) : (
                                <HighlightOffRoundedIcon sx={{ fontSize: 16, mt: '2px', color: 'var(--mui-palette-text-muted)' }} aria-label="Not met" />
                            )}
                            <Typography sx={{ fontSize: '0.78rem', color: c.matched ? 'var(--crm-slate-900)' : 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>{c.text}</Typography>
                        </Box>
                    ))}
                </Box>
            )}
            {trial.method && (trial.outcome === 'picked' || trial.outcome === 'nobody_available') && (
                <Typography sx={{ mt: 0.75, fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                    {ASSIGN_METHOD_LABELS[trial.method]}
                    {trial.method !== 'user' && trial.pool?.length ? ` between ${trial.pool.map(personName).join(', ')}` : ''}.
                    {trial.picked ? ` Picked ${personName(trial.picked)}.` : ''}
                    {trial.team ? ` Helpdesk team: ${trial.team}.` : ''}
                    {passed.length > 0 ? ` Passed over: ${passed.map((p) => `${personName(p.username)} (${REASONS[p.reason]})`).join(', ')}.` : ''}
                </Typography>
            )}
        </Box>
    );
}

/**
 * How an auto-assignment came out (F-05 "Why was this assigned?" and "Test on a record"): who got the record, then each
 * rule the engine tried, in order, with its conditions, and the people passed over.
 */
export function AssignmentExplanation({ explanation, verb = 'was' }: { explanation: Explanation; verb?: 'was' | 'would be' }) {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{explanationHeadline(explanation, verb)}</Typography>
            {explanation.businessOpen === false && (
                <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)' }}>The business was closed at the time (Business hours).</Typography>
            )}
            {explanation.trials.length > 0 ? (
                <Box component="ol" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                    {explanation.trials.map((t, i) => (
                        <TrialRow key={`${t.ruleId}-${i}`} trial={t} index={i} />
                    ))}
                </Box>
            ) : (
                <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)' }}>There were no rules to try.</Typography>
            )}
        </Box>
    );
}
