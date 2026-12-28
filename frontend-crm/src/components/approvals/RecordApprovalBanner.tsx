'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, Collapse, Container, Typography } from '@mui/material';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import { errorMessage, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { recordNounOf } from '@/components/settings/workflows/workflowUi';
import { useApprovalActions, useRecordApproval } from '@/hooks/queries/useApprovals';
import { isApprovalModule, type ApprovalModule, type HoldAction, type RecordApproval } from '@/types/approval.types';
import { ApprovalRequestPanes, RequestStatusChip } from './ApprovalRequestDetail';

type Tone = 'warning' | 'error' | 'success' | 'neutral';

const TONE_SX: Record<Tone, { backgroundColor: string; borderColor: string; icon: string }> = {
    warning: { backgroundColor: 'var(--mui-palette-warning-soft)', borderColor: 'var(--mui-palette-warning-softBorder)', icon: 'var(--crm-amber-700)' },
    error: { backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)', icon: 'var(--mui-palette-error-main)' },
    success: { backgroundColor: 'var(--mui-palette-success-soft)', borderColor: 'var(--mui-palette-success-softBorder)', icon: 'var(--mui-palette-success-main)' },
    neutral: { backgroundColor: 'var(--mui-palette-background-subtle)', borderColor: 'var(--mui-palette-border-main)', icon: 'var(--mui-palette-text-secondary)' },
};

/** What each hold stops, as a phrase of the banner's "… are held" sentence. */
const HOLD_PHRASES: Record<HoldAction, string> = {
    pdf: 'its PDF',
    email: 'customer emails',
    convert: 'converting it',
    closedWon: 'closing it as won',
    quoteStage: 'moving its Quote Stage on',
};

/** "Its PDF, customer emails and closing it as won are held until it is approved." ('' when nothing is held). */
function heldSentence(holds: readonly HoldAction[]): string {
    const phrases = holds.map((hold) => HOLD_PHRASES[hold]);
    if (phrases.length === 0) return '';
    const list = phrases.length === 1 ? phrases[0] : `${phrases.slice(0, -1).join(', ')} and ${phrases[phrases.length - 1]}`;
    return ` ${list[0].toUpperCase()}${list.slice(1)} ${phrases.length === 1 && !list.endsWith('s') ? 'is' : 'are'} held until it is approved.`;
}

const SEND_DEAL_AGAIN = 'To send it again, change the Sales Stage to Closed Won.';

/** What the banner says for the record's standing; null when there is nothing to say. */
function messageOf(standing: RecordApproval, module: ApprovalModule): { tone: Tone; text: string } | null {
    const noun = recordNounOf(module);
    // An opportunity is sent only by changing it to Closed Won, the one thing held (CRM-684): nothing more to list.
    const isDeal = module === 'opportunities';
    const held = isDeal ? '' : heldSentence(standing.holds ?? []);
    switch (standing.state) {
        case 'pending':
            return { tone: 'warning', text: `This ${noun} is waiting for approval and can't be changed until it is approved, rejected or recalled.${held}` };
        case 'needed':
            return { tone: 'warning', text: `This ${noun} needs approval.${held}` };
        case 'rejected':
            return { tone: 'error', text: isDeal ? `The approval was rejected. ${SEND_DEAL_AGAIN}` : `The approval was rejected. Change the ${noun} or send it for approval again.${held}` };
        case 'recalled':
            return { tone: 'neutral', text: isDeal ? `The approval request was recalled. ${SEND_DEAL_AGAIN}` : `The approval request was recalled. Send the ${noun} for approval when it is ready.${held}` };
        case 'open':
            return standing.request?.status === 'approved' ? { tone: 'success', text: `This ${noun} was approved as it is now.` } : null;
    }
}

interface RecordApprovalBannerProps {
    /** The record's module key ("quotations"); modules without approvals show nothing. */
    module: string;
    entityId: string | null | undefined;
    /** On a record page: the banner sits in the page's container, under the navbar. */
    page?: boolean;
}

/**
 * Where a record stands with approvals (AUT-03), in its drawer and on its page: waiting, needed, rejected, recalled
 * or approved, with the request's steps, Approve / Reject / Recall for whoever may, and "Send for approval" (never on an
 * opportunity: changing it to Closed Won asks, CRM-684). Shows nothing while approvals are off or no process applies.
 */
export function RecordApprovalBanner({ module, entityId, page = false }: RecordApprovalBannerProps) {
    const approvalModule = isApprovalModule(module) ? module : null;
    const standing = useRecordApproval(approvalModule, entityId);
    const actions = useApprovalActions();
    const [open, setOpen] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const data = standing.data;
    const message = data && approvalModule ? messageOf(data, approvalModule) : null;
    if (!data || !approvalModule || !entityId || !message) return null;
    const tone = TONE_SX[message.tone];
    const request = data.request;
    const showDecide = !open && !!request?.canDecide;

    const submit = () => {
        setError(null);
        actions.submit.mutate({ module: approvalModule, entityId }, { onError: (err) => setError(errorMessage(err, 'Could not send it for approval.')) });
    };

    const banner = (
        <Box
            role="status"
            sx={{ mb: page ? 0 : 2, p: 1.25, borderRadius: '10px', border: '1px solid', borderColor: tone.borderColor, backgroundColor: tone.backgroundColor, minWidth: 0 }}
        >
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, flexWrap: 'wrap' }}>
                <FactCheckOutlinedIcon sx={{ fontSize: 20, mt: 0.25, color: tone.icon, flexShrink: 0 }} />
                <Box sx={{ flex: '1 1 220px', minWidth: 0 }}>
                    <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{message.text}</Typography>
                    {request && (
                        <Box sx={{ mt: 0.5 }}>
                            <RequestStatusChip request={request} />
                        </Box>
                    )}
                </Box>
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', ml: 'auto' }}>
                    {request && (
                        <Button
                            size="small"
                            variant={showDecide ? 'contained' : 'outlined'}
                            onClick={() => setOpen((v) => !v)}
                            aria-expanded={open}
                            endIcon={<ExpandMoreRoundedIcon sx={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />}
                            sx={{ ...(showDecide ? primaryButtonSx : secondaryButtonSx), minHeight: 36 }}
                        >
                            {showDecide ? 'Decide' : open ? 'Hide details' : 'Details'}
                        </Button>
                    )}
                    {data.canSubmit && (
                        <Button size="small" variant="contained" onClick={submit} disabled={actions.submit.isPending} sx={{ ...primaryButtonSx, minHeight: 36 }}>
                            {actions.submit.isPending ? 'Sending…' : 'Send for approval'}
                        </Button>
                    )}
                </Box>
            </Box>
            {error && (
                <Alert severity="error" sx={{ mt: 1 }}>
                    {error}
                </Alert>
            )}
            {request && (
                <Collapse in={open} unmountOnExit>
                    <Box sx={{ mt: 1.25, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)', overflow: 'hidden', minWidth: 0 }}>
                        <ApprovalRequestPanes request={request} stacked={!page} />
                    </Box>
                </Collapse>
            )}
        </Box>
    );

    return page ? (
        <Container maxWidth="xl" sx={{ pt: 2 }}>
            {banner}
        </Container>
    ) : (
        banner
    );
}
