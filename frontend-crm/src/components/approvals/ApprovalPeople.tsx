'use client';

import React from 'react';
import { Box, Typography } from '@mui/material';
import { ClampedText } from '@/components/common/ClampedText';
import { UserAvatar } from '@/components/common/UserAvatar';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';
import { useAuth } from '@/context/AuthContext';
import type { ApprovalRequest, ApprovalStepState, ApprovalTask } from '@/types/approval.types';
import { fmtInstant } from '@/utils/formats';
import { REQUEST_STATUS_LABELS, stepModeNote, TASK_STATUS_COLOR, TASK_STATUS_LABELS } from './approvalUi';

const STEP_STATE_LABELS: Record<ApprovalStepState['state'], string> = { done: 'Done', current: 'Now', upcoming: 'Next', skipped: 'Skipped: nobody to ask' };
const SOURCE_NOTES: Record<ApprovalTask['source'], string | null> = { step: null, fallback: 'Fallback approver', admins: 'Approvals admin: nobody else to ask', escalation: 'Escalated' };

export const panelTitleSx = { fontSize: '0.75rem', fontWeight: 700, lineHeight: 1.5, color: 'var(--mui-palette-text-secondary)', ...sectionTitleCaseSx } as const;
const noteSx = { fontSize: '0.8rem', lineHeight: 1.45, color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' } as const;

/** Someone the step asked, and what they said. `showStatus`: off while everybody asked is still waiting. */
function Person({ task, isReader, showStatus }: { task: ApprovalTask; isReader: boolean; showStatus: boolean }) {
    const source = SOURCE_NOTES[task.source];
    const decidedAt = task.decidedAt && task.status !== 'closed' ? fmtInstant(task.decidedAt) : null;
    return (
        <Box component="li" sx={{ display: 'flex', gap: 1.25, alignItems: 'flex-start', minWidth: 0 }}>
            <UserAvatar name={task.approverName} size={30} sx={isReader ? undefined : { background: 'var(--crm-slate-200)', color: 'var(--crm-slate-700)' }} />
            <Box sx={{ flex: 1, minWidth: 0, pt: '4px' }}>
                <Box sx={{ display: 'flex', columnGap: 1, flexWrap: 'wrap', alignItems: 'baseline' }}>
                    <Typography sx={{ flex: '1 1 auto', minWidth: 0, fontSize: '0.875rem', lineHeight: 1.5, fontWeight: isReader ? 700 : 500, color: isReader ? 'var(--crm-slate-900)' : 'var(--crm-slate-700)', overflowWrap: 'anywhere' }}>
                        {task.approverName}
                        {isReader && ' (you)'}
                    </Typography>
                    {showStatus && <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: TASK_STATUS_COLOR[task.status] }}>{TASK_STATUS_LABELS[task.status]}</Typography>}
                </Box>
                {(source || decidedAt) && <Typography sx={noteSx}>{[source, decidedAt].filter(Boolean).join(' · ')}</Typography>}
                {task.comment && <ClampedText sx={{ mt: 0.25, fontSize: '0.85rem', lineHeight: 1.5, color: 'var(--crm-slate-900)' }}>{task.comment}</ClampedText>}
            </Box>
        </Box>
    );
}

function StepPeople({ step, reader }: { step: ApprovalStepState; reader: string | undefined }) {
    if (step.tasks.length === 0) return <Typography sx={{ ...noteSx, color: 'var(--crm-slate-700)' }}>{step.label}</Typography>;
    const asked = step.tasks.filter((t) => t.source !== 'escalation').length;
    const showStatus = step.tasks.some((t) => t.status !== 'waiting');
    return (
        <>
            <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                {step.tasks.map((task) => (
                    <Person key={`${task.approver}:${task.source}`} task={task} isReader={task.approver.toLowerCase() === reader?.toLowerCase()} showStatus={showStatus} />
                ))}
            </Box>
            {step.state === 'current' && asked > 1 && <Typography sx={noteSx}>{stepModeNote(step.mode, asked)}</Typography>}
        </>
    );
}

/** Who is asked to approve a request, step by step, what they said, and how it ended (CRM-736). */
export function ApprovalPeople({ request }: { request: ApprovalRequest }) {
    const { user } = useAuth();
    const manySteps = request.steps.length > 1;
    // The decision that ended it already shows, with its comment, under the person who made it.
    const tasks = request.steps.flatMap((step) => step.tasks);
    const lastStep = request.steps.find((step) => step.step === request.step)?.tasks ?? [];
    const closeComment = tasks.some((t) => t.comment === request.closeComment) ? null : request.closeComment;
    const showsEnd = Boolean(closeComment) || !lastStep.some((t) => t.status === request.status);
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            <Typography component="h3" sx={panelTitleSx}>
                {manySteps ? 'Approval steps' : request.status === 'pending' ? 'Who can approve' : 'Who was asked'}
            </Typography>
            {request.steps.map((step) => (
                <Box key={step.step} sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
                    {(manySteps || step.state === 'skipped') && (
                        <Box sx={{ display: 'flex', gap: 1, justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap' }}>
                            <Typography component="h4" sx={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                                Step {step.step}
                            </Typography>
                            <Typography sx={{ ...noteSx, fontWeight: 700, ...(step.state === 'current' ? { color: 'var(--crm-amber-700)' } : {}) }}>{STEP_STATE_LABELS[step.state]}</Typography>
                        </Box>
                    )}
                    <StepPeople step={step} reader={user?.username} />
                </Box>
            ))}
            {request.closedAt && showsEnd && (
                <Box sx={{ pt: 1.5, borderTop: '1px solid var(--mui-palette-border-main)', minWidth: 0 }}>
                    <Typography sx={{ fontSize: '0.875rem', lineHeight: 1.5, fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                        {REQUEST_STATUS_LABELS[request.status]} by {request.closedByName ?? 'the CRM'}
                    </Typography>
                    <Typography sx={noteSx}>{fmtInstant(request.closedAt)}</Typography>
                    {closeComment && <ClampedText sx={{ mt: 0.5, fontSize: '0.85rem', lineHeight: 1.5, color: 'var(--crm-slate-900)' }}>{closeComment}</ClampedText>}
                </Box>
            )}
        </Box>
    );
}
