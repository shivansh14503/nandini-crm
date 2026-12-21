'use client';

import React from 'react';
import { Alert, Box, Skeleton, Tooltip, Typography } from '@mui/material';
import AttachFileRoundedIcon from '@mui/icons-material/AttachFileRounded';
import ForwardToInboxOutlinedIcon from '@mui/icons-material/ForwardToInboxOutlined';
import { ClampedText } from '@/components/common/ClampedText';
import { RecordEmailsPanel } from '@/components/email-log/RecordEmailsPanel';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { formatDateTime, StatusChip } from '@/components/settings/integrations/integrationUi';
import { useSentRecordEmails } from '@/hooks/queries/useCustomerEmails';
import type { CustomerEmailModule, RecordEmail } from '@/types/customerEmail.types';
import type { EmailLogModule } from '@/types/emailLog.types';
import { TicketEmailsSection } from '@/components/tickets/TicketEmailsSection';
import { fileSizeLabel, hintSx, SEND_STATUS } from './customerEmailUi';
import { SendEmailButton } from './SendEmailButton';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

const sectionTitleSx = { fontWeight: 700, fontSize: '0.86rem', color: 'var(--crm-slate-900)', ...sectionTitleCaseSx } as const;

function SentEmailRow({ email }: { email: RecordEmail }) {
    const status = email.status ? SEND_STATUS[email.status] : null;
    const recipients = [...email.to, ...email.cc];
    return (
        <Box
            component="li"
            sx={{
                listStyle: 'none',
                p: { xs: 1.25, sm: 1.5 },
                borderRadius: '10px',
                border: '1px solid var(--mui-palette-border-main)',
                backgroundColor: 'var(--mui-palette-background-paper)',
                display: 'flex',
                flexDirection: 'column',
                gap: 0.6,
                minWidth: 0,
            }}
        >
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, minWidth: 0 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{email.subject}</Typography>
                    <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>
                        {formatDateTime(email.createdAt)} · by {email.sentByName}
                    </Typography>
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
                    {email.attachments.length > 0 && (
                        <Tooltip title={email.attachments.map((a) => `${a.fileName} (${fileSizeLabel(a.size)})`).join(', ')}>
                            <AttachFileRoundedIcon aria-label={`${email.attachments.length} attachment(s)`} sx={{ fontSize: 16, color: 'var(--mui-palette-text-muted)' }} />
                        </Tooltip>
                    )}
                    {status && (
                        <StatusChip tone={status.tone} title={email.retrying ? 'The CRM tries again automatically' : undefined}>
                            {email.retrying ? 'Retrying' : status.label}
                        </StatusChip>
                    )}
                </Box>
            </Box>
            <Typography sx={{ fontSize: '0.76rem', color: 'var(--crm-slate-700)', overflowWrap: 'anywhere' }}>To {recipients.join(', ')}</Typography>
            <ClampedText sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>{email.body}</ClampedText>
        </Box>
    );
}

function SentEmails({ module, recordId }: { module: CustomerEmailModule; recordId: string }) {
    const query = useSentRecordEmails(module, recordId);
    if (query.isLoading) return <Skeleton variant="rounded" height={92} />;
    if (query.isError) return <Alert severity="error">{errorMessage(query.error, 'Could not load the sent emails.')}</Alert>;
    const items = query.data ?? [];
    if (items.length === 0) {
        return (
            <Box sx={{ p: 2.5, textAlign: 'center', borderRadius: '10px', border: '1px dashed var(--mui-palette-border-strong)', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                <ForwardToInboxOutlinedIcon sx={{ fontSize: 26, color: 'var(--mui-palette-text-muted)' }} />
                <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)', mt: 0.5 }}>No emails sent from the CRM yet</Typography>
                <Typography sx={{ ...hintSx, mt: 0.25 }}>Emails you send with Send email appear here.</Typography>
            </Box>
        );
    }
    return (
        <Box component="ul" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
            {items.map((email) => (
                <SentEmailRow key={email.id} email={email} />
            ))}
        </Box>
    );
}

/**
 * A record's Email History (record page Related tab): on a ticket, the emails its support mailbox received and the acknowledgements sent (SVC-02);
 * the emails sent from the CRM (COM-01, with Send email) and, while email logging is on for leads, contacts,
 * opportunities and referrals, the emails logged from employees' mailboxes (Calendar Phase 4).
 */
export function RecordEmailsTab({ sent, logged }: { sent?: { module: CustomerEmailModule; id: string }; logged?: { module: EmailLogModule; id: string } }) {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            {sent?.module === 'tickets' && <TicketEmailsSection ticketId={sent.id} titleSx={sectionTitleSx} />}
            {sent && (
                <Box component="section" aria-label="Sent from the CRM" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
                        <Typography component="h3" sx={sectionTitleSx}>
                            Sent from the CRM
                        </Typography>
                        <SendEmailButton module={sent.module} recordId={sent.id} variant="button" />
                    </Box>
                    <SentEmails module={sent.module} recordId={sent.id} />
                </Box>
            )}
            {logged && (
                <Box component="section" aria-label="Logged from mailboxes" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
                    {sent && (
                        <Typography component="h3" sx={sectionTitleSx}>
                            Logged from mailboxes
                        </Typography>
                    )}
                    <RecordEmailsPanel module={logged.module} id={logged.id} />
                </Box>
            )}
        </Box>
    );
}
