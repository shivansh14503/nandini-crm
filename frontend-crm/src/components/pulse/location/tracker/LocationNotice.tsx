'use client';

import { useState } from 'react';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import type { LocationNoticeTerms } from './locating';

export interface LocationNoticeProps {
    terms: LocationNoticeTerms;
    /** The answer couldn't be saved. */
    failed: boolean;
    onLater: () => void;
    onContinue: () => Promise<void>;
}

const often = (minutes: number) => (minutes === 1 ? 'every minute' : minutes === 60 ? 'every hour' : `every ${minutes} minutes`);

/**
 * What a person reads before their browser asks for their location (CRM-728). Everything in it must stay true: when
 * something about recording locations changes (location.record.ts, location.access.ts), change it here too.
 */
export function LocationNotice({ terms: { everyMinutes, keepDays }, failed, onLater, onContinue }: LocationNoticeProps) {
    const [busy, setBusy] = useState(false);
    const goOn = async () => {
        setBusy(true);
        await onContinue();
        setBusy(false);
    };
    const points: readonly [string, string][] = [
        ['When', `In business hours, while the CRM is open in front of you: at the moment ${often(everyMinutes)}, and whenever somebody who may see it asks.`],
        ['Why', 'So the company knows where its people are working.'],
        ['Who sees it', 'People whose role allows it, such as admins and your managers. Never somebody you are above. The CRM writes down who looked.'],
        ['How long', `At the moment it is deleted after ${keepDays} days.`],
    ];
    return (
        <Dialog open maxWidth="xs" fullWidth aria-labelledby="location-notice-title" slotProps={{ paper: { sx: { borderRadius: '14px', m: 2, width: 'calc(100% - 32px)' } } }}>
            <DialogTitle component="div" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, pb: 1 }}>
                <Box aria-hidden sx={{ width: 40, height: 40, borderRadius: '12px', display: 'grid', placeItems: 'center', flexShrink: 0, color: 'var(--crm-text-blue-600)', backgroundColor: 'var(--mui-palette-primary-soft)' }}>
                    <PlaceOutlinedIcon />
                </Box>
                <Typography id="location-notice-title" component="h2" sx={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--crm-slate-900)' }}>
                    The CRM records your location
                </Typography>
            </DialogTitle>
            <DialogContent>
                <Box component="dl" sx={{ m: 0, display: 'grid', gap: 1.25 }}>
                    {points.map(([name, text]) => (
                        <Box key={name}>
                            <Typography component="dt" sx={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                                {name}
                            </Typography>
                            <Typography component="dd" sx={{ m: 0, fontSize: '0.85rem', lineHeight: 1.55, color: 'var(--mui-palette-text-secondary)' }}>
                                {text}
                            </Typography>
                        </Box>
                    ))}
                </Box>
                <Typography sx={{ mt: 2, fontSize: '0.85rem', lineHeight: 1.55, color: 'var(--crm-slate-700)' }}>
                    If your browser asks for your permission next, allow it for every visit, not just this time, so that it doesn’t ask again. Without it your location isn’t recorded, and whoever may see locations sees that yours is missing. You can change your answer in the browser at any time.
                </Typography>
                {failed && (
                    <Alert severity="error" sx={{ mt: 2 }}>
                        That didn’t work. Check your connection and try again.
                    </Alert>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2.5, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={onLater} disabled={busy} sx={{ ...secondaryButtonSx, minHeight: 40 }}>
                    Not now
                </Button>
                <Button variant="contained" onClick={() => void goOn()} disabled={busy} sx={{ ...primaryButtonSx, minHeight: 40 }}>
                    Continue
                </Button>
            </DialogActions>
        </Dialog>
    );
}
