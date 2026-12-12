'use client';

import React from 'react';
import { Alert, Box, Chip, Skeleton, Tooltip, Typography } from '@mui/material';
import AttachFileRoundedIcon from '@mui/icons-material/AttachFileRounded';
import CallMadeRoundedIcon from '@mui/icons-material/CallMadeRounded';
import CallReceivedRoundedIcon from '@mui/icons-material/CallReceivedRounded';
import BlockRoundedIcon from '@mui/icons-material/BlockRounded';
import type { SxProps, Theme } from '@mui/material/styles';
import { ClampedText } from '@/components/common/ClampedText';
import { fileSizeLabel, SEND_STATUS } from '@/components/customer-emails/customerEmailUi';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { formatDateTime, StatusChip } from '@/components/settings/integrations/integrationUi';
import { useTicketEmails } from '@/hooks/queries/useTicketEmails';
import { ticketEmailService } from '@/services/ticketEmail.service';
import type { TicketAttachmentSkipReason, TicketEmail, TicketEmailAddress, TicketEmailAttachment, TicketEmailKind } from '@/types/ticketEmail.types';

/**
 * The emails of a ticket's support mailbox thread (SVC-02 email to ticket, docs/system-design.md §8.47), on the ticket's
 * Emails tab: the email that opened it, the customer's replies and the acknowledgement sent back, oldest first, with
 * their files. Plain text only (React escapes every string). Nothing shows for a ticket that didn't come by email.
 */

const KIND_LABELS: Record<TicketEmailKind, string> = {
    opened: 'Opened the ticket',
    reply: 'Reply',
    reopened: 'Reply, reopened the ticket',
    acknowledgement: 'Acknowledgement',
};

const SKIP_LABELS: Record<TicketAttachmentSkipReason, string> = {
    too_large: 'not kept: too large',
    too_many: 'not kept: over 10 files',
    blocked_type: 'not kept: program files are refused',
    infected: 'not kept: a virus was found',
    not_scanned: 'not kept: could not be virus scanned',
    unreadable: 'not kept: could not be read',
};

const addressText = (a: TicketEmailAddress) => (a.name ? `${a.name} <${a.email}>` : a.email);

const fileChipSx = {
    maxWidth: '100%',
    height: 28,
    borderRadius: '8px',
    fontSize: '0.74rem',
    border: '1px solid var(--mui-palette-border-main)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    color: 'var(--crm-slate-700)',
    '& .MuiChip-label': { overflow: 'hidden', textOverflow: 'ellipsis' },
} as const;

function AttachmentChip({ file }: { file: TicketEmailAttachment }) {
    const url = ticketEmailService.fileUrl(file);
    const label = `${file.fileName} (${fileSizeLabel(file.sizeBytes)})`;
    if (!url) {
        return (
            <Tooltip title={file.skipped ? `${file.fileName}: ${SKIP_LABELS[file.skipped]}` : file.fileName}>
                <Chip
                    size="small"
                    icon={<BlockRoundedIcon sx={{ fontSize: 15 }} />}
                    label={`${file.fileName}, ${file.skipped ? SKIP_LABELS[file.skipped] : 'not kept'}`}
                    sx={{ ...fileChipSx, borderStyle: 'dashed', color: 'var(--mui-palette-text-secondary)', '& .MuiChip-icon': { color: 'var(--mui-palette-text-muted)' } }}
                />
            </Tooltip>
        );
    }
    return (
        <Chip
            size="small"
            component="a"
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            clickable
            icon={<AttachFileRoundedIcon sx={{ fontSize: 15 }} />}
            label={label}
            sx={{
                ...fileChipSx,
                transition: 'all 0.15s ease',
                '& .MuiChip-icon': { color: 'var(--mui-palette-text-muted)' },
                '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
            }}
        />
    );
}

function TicketEmailRow({ email }: { email: TicketEmail }) {
    const outgoing = email.direction === 'out';
    const status = outgoing && email.status ? SEND_STATUS[email.status] : null;
    const from = email.fromName ? `${email.fromName} <${email.fromEmail}>` : email.fromEmail;
    const recipients = [...email.to, ...email.cc].map(addressText).join(', ');
    return (
        <Box
            component="li"
            sx={{
                listStyle: 'none',
                p: { xs: 1.25, sm: 1.5 },
                borderRadius: '10px',
                border: '1px solid var(--mui-palette-border-main)',
                backgroundColor: outgoing ? 'var(--mui-palette-background-subtle)' : 'var(--mui-palette-background-paper)',
                display: 'flex',
                flexDirection: 'column',
                gap: 0.6,
                minWidth: 0,
            }}
        >
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, minWidth: 0 }}>
                <Tooltip title={outgoing ? 'Sent' : 'Received'}>
                    {outgoing ? (
                        <CallMadeRoundedIcon aria-label="Sent" sx={{ fontSize: 18, mt: '2px', color: 'var(--mui-palette-text-muted)' }} />
                    ) : (
                        <CallReceivedRoundedIcon aria-label="Received" sx={{ fontSize: 18, mt: '2px', color: 'var(--crm-text-blue-600)' }} />
                    )}
                </Tooltip>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{email.subject}</Typography>
                    <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                        {formatDateTime(email.sentAt)} · {KIND_LABELS[email.kind]}
                    </Typography>
                </Box>
                {status && (
                    <Box sx={{ flexShrink: 0 }}>
                        <StatusChip tone={status.tone}>{status.label}</StatusChip>
                    </Box>
                )}
            </Box>
            <Typography sx={{ fontSize: '0.76rem', color: 'var(--crm-slate-700)', overflowWrap: 'anywhere' }}>
                From {from}
                {recipients ? ` to ${recipients}` : ''}
            </Typography>
            {email.body && <ClampedText sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>{email.body}</ClampedText>}
            {email.attachments.length > 0 && (
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, minWidth: 0 }}>
                    {email.attachments.map((file) => (
                        <AttachmentChip key={file.id} file={file} />
                    ))}
                </Box>
            )}
        </Box>
    );
}

export function TicketEmailsSection({ ticketId, titleSx }: { ticketId: string; titleSx: SxProps<Theme> }) {
    const query = useTicketEmails(ticketId);
    if (query.isLoading) return <Skeleton variant="rounded" height={92} />;
    if (query.isError) return <Alert severity="error">{errorMessage(query.error, 'Could not load the ticket’s emails.')}</Alert>;
    const items = query.data ?? [];
    if (items.length === 0) return null;
    return (
        <Box component="section" aria-label="Support mailbox" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
            <Typography component="h3" sx={titleSx}>
                Support mailbox
            </Typography>
            <Box component="ul" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                {items.map((email) => (
                    <TicketEmailRow key={email.id} email={email} />
                ))}
            </Box>
        </Box>
    );
}
