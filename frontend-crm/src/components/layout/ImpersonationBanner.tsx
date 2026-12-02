'use client';

import { useState } from 'react';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import SupervisorAccountRoundedIcon from '@mui/icons-material/SupervisorAccountRounded';
import { useAuth } from '@/context/AuthContext';
import { displayName } from '@/components/common/UserAvatar';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { useRightPanelWidth } from './rightPanelStore';

/**
 * "Sign in as" (SEC-11c): while an admin is signed in as another user, a pill floats at the bottom centre of every page
 * saying so, with "Return to your account". Mounted once in the root layout (inside AuthProvider); renders nothing
 * otherwise. Fixed, so it never moves the sticky navbar; it sits under drawers and dialogs (their own Save buttons stay
 * reachable) and is centred beside a docked detail panel rather than over it. The navbar's user menu offers the same
 * return.
 */
export function ImpersonationBanner() {
    const { user, stopImpersonation } = useAuth();
    const panelWidth = useRightPanelWidth();
    const [returning, setReturning] = useState(false);
    const [error, setError] = useState<string | null>(null);

    if (!user?.impersonator) return null;
    const name = displayName(user);

    const returnToAccount = async () => {
        if (returning) return;
        setReturning(true);
        setError(null);
        try {
            // Loads Admin › Users afresh on success, so the button stays busy until the page goes.
            await stopImpersonation();
        } catch (err) {
            setError(errorMessage(err, 'Could not return to your account. Try again.'));
            setReturning(false);
        }
    };

    return (
        <>
            {/* Room at the end of the page, so the last rows can scroll out from under the pill. */}
            <Box aria-hidden sx={{ height: { xs: 132, sm: 84 } }} />
            <Box
                role="status"
                aria-live="polite"
                sx={{
                    position: 'fixed',
                    bottom: { xs: 12, sm: 16 },
                    // Centred in the space left of a docked detail panel (only docked on wide screens).
                    left: panelWidth > 0 ? `calc((100% - ${panelWidth}px) / 2)` : '50%',
                    transform: 'translateX(-50%)',
                    // Above the page, under the navbar (1200), drawers and dialogs.
                    zIndex: 1190,
                    width: 'max-content',
                    maxWidth: panelWidth > 0 ? `calc(100% - ${panelWidth}px - 24px)` : 'calc(100% - 24px)',
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: { xs: 1, sm: 1.5 },
                    px: { xs: 1.5, sm: 2 },
                    py: { xs: 1.25, sm: 1 },
                    borderRadius: { xs: '14px', sm: '999px' },
                    backgroundColor: 'var(--mui-palette-warning-soft)',
                    border: '1px solid var(--mui-palette-warning-softBorder)',
                    boxShadow: '0 8px 24px rgba(15, 23, 42, 0.16)',
                    color: 'var(--crm-amber-800)',
                }}
            >
                <SupervisorAccountRoundedIcon aria-hidden sx={{ fontSize: 20, color: 'var(--crm-amber-700)', flexShrink: 0 }} />
                <Box sx={{ flex: '1 1 220px', minWidth: 0 }}>
                    <Typography sx={{ fontSize: '0.8rem', lineHeight: 1.45, color: 'inherit', overflowWrap: 'anywhere' }}>
                        You&apos;re signed in as <strong>{name}</strong>. Changes are saved as them and recorded under your name.
                    </Typography>
                    {error && (
                        <Typography role="alert" sx={{ fontSize: '0.74rem', lineHeight: 1.4, mt: 0.25, color: 'var(--mui-palette-error-main)', overflowWrap: 'anywhere' }}>
                            {error}
                        </Typography>
                    )}
                </Box>
                <Button
                    variant="outlined"
                    onClick={() => void returnToAccount()}
                    disabled={returning}
                    startIcon={returning ? <CircularProgress size={14} color="inherit" /> : undefined}
                    sx={{
                        flex: { xs: '1 1 100%', sm: 'none' },
                        minHeight: 40,
                        px: 2,
                        borderRadius: '999px',
                        textTransform: 'none',
                        fontWeight: 600,
                        fontSize: '0.8rem',
                        whiteSpace: 'nowrap',
                        border: '1px solid var(--mui-palette-border-strong)',
                        color: 'var(--crm-slate-700)',
                        backgroundColor: 'var(--mui-palette-background-paper)',
                        transition: 'all 0.15s ease',
                        '&:hover': {
                            borderColor: 'var(--crm-blue-300)',
                            backgroundColor: 'var(--mui-palette-primary-soft)',
                            color: 'var(--crm-text-blue-700)',
                        },
                        '&:focus-visible': { boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.22)' },
                    }}
                >
                    {returning ? 'Returning…' : 'Return to your account'}
                </Button>
            </Box>
        </>
    );
}
