'use client';

import React, { useState } from 'react';
import { Button, IconButton, Tooltip } from '@mui/material';
import ForwardToInboxOutlinedIcon from '@mui/icons-material/ForwardToInboxOutlined';
import { AppToast } from '@/components/common/AppToast';
import { secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import type { CustomerEmailModule } from '@/types/customerEmail.types';
import { EmailComposeDialog } from './EmailComposeDialog';

const headerIconSx = {
    width: 34,
    height: 34,
    p: 0,
    borderRadius: '8px',
    color: 'var(--crm-text-blue-600)',
    backgroundColor: 'var(--mui-palette-primary-soft)',
    border: '1px solid var(--mui-palette-primary-softBorder)',
    transition: 'all 0.15s ease',
    '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'rgb(var(--crm-accent-rgb) / 0.16)', borderColor: 'var(--crm-blue-300)' },
} as const;

/**
 * The Email button of a record (COM-01): opens the compose dialog. `icon` for the record drawer's header, `button`
 * for the Emails tab.
 */
export function SendEmailButton({ module, recordId, variant = 'icon' }: { module: CustomerEmailModule; recordId: string; variant?: 'icon' | 'button' }) {
    const [open, setOpen] = useState(false);
    const [toast, setToast] = useState<string | null>(null);
    return (
        <>
            {variant === 'icon' ? (
                <Tooltip title="Send email">
                    <IconButton size="small" aria-label="Send email" onClick={() => setOpen(true)} sx={headerIconSx}>
                        <ForwardToInboxOutlinedIcon sx={{ fontSize: 18 }} />
                    </IconButton>
                </Tooltip>
            ) : (
                <Button variant="outlined" size="small" startIcon={<ForwardToInboxOutlinedIcon sx={{ fontSize: 16 }} />} onClick={() => setOpen(true)} sx={{ ...secondaryButtonSx, minHeight: 34 }}>
                    Send email
                </Button>
            )}
            {open && (
                <EmailComposeDialog
                    module={module}
                    recordId={recordId}
                    onClose={() => setOpen(false)}
                    onSent={(message) => {
                        setOpen(false);
                        setToast(message);
                    }}
                />
            )}
            <AppToast open={Boolean(toast)} message={toast ?? ''} severity="success" onClose={() => setToast(null)} />
        </>
    );
}
