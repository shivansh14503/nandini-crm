'use client';

import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { errorMessage, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useAcceptPulseNotice } from '@/hooks/queries/usePulse';

/**
 * The notice to staff (Pulse, CRM-687): what the CRM records about the signed-in person and who sees it. Nothing is
 * recorded before they accept it. "Not now" keeps it away until the page is loaded again; it never blocks their work.
 */
export function PulseNoticeDialog({ text, onLater }: { text: string; onLater: () => void }) {
    const accept = useAcceptPulseNotice();
    return (
        <Dialog open onClose={onLater} maxWidth="xs" fullWidth aria-labelledby="pulse-notice-title">
            <DialogTitle id="pulse-notice-title" sx={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--crm-slate-900)', pb: 1 }}>
                What the CRM records about you
            </DialogTitle>
            <DialogContent>
                <Typography sx={{ fontSize: '0.875rem', lineHeight: 1.6, color: 'var(--mui-palette-text-primary)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{text}</Typography>
                {accept.isError && (
                    <Alert severity="error" sx={{ mt: 2 }}>
                        {errorMessage(accept.error)}
                    </Alert>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                    <Button variant="outlined" onClick={onLater} disabled={accept.isPending} sx={{ ...secondaryButtonSx, minHeight: 40 }}>
                        Not now
                    </Button>
                    <Button variant="contained" onClick={() => accept.mutate()} disabled={accept.isPending} sx={{ ...primaryButtonSx, minHeight: 40 }}>
                        I accept
                    </Button>
                </Box>
            </DialogActions>
        </Dialog>
    );
}
