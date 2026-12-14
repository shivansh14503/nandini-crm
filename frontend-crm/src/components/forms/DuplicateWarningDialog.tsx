'use client';

import React from 'react';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography, useMediaQuery, useTheme } from '@mui/material';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import ErrorOutlineRoundedIcon from '@mui/icons-material/ErrorOutlineRounded';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { RecordLink } from '@/components/common/RecordLink';
import { RaisedLayer } from '@/components/common/RaisedLayer';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { getModuleColor } from '@/theme/moduleColors';
import type { DuplicateMatch } from '@/types/duplicates.types';
import {
    DUPLICATE_MODULE_ICON,
    duplicateModuleColorKey,
    DUPLICATE_MODULE_ROUTE,
    DUPLICATE_MODULE_SERIES,
    duplicateModuleChipLabel,
    duplicateModuleWithArticle,
    matchedOnText,
} from './duplicateMatchDisplay';

export interface DuplicateWarningDialogProps {
    open: boolean;
    matches: readonly DuplicateMatch[];
    /** Matches found beyond the ones listed. */
    moreCount?: number;
    /** "Go back": the save doesn't happen. */
    onCancel: () => void;
    /** "Save anyway": resend the save with the acknowledgement. */
    onConfirm: () => void;
    /** "Use this one" on each visible match (Convert Lead links the existing record instead of creating one). */
    onPick?: (match: DuplicateMatch) => void;
    /** Which matches can be picked (default: every visible one). */
    canPick?: (match: DuplicateMatch) => boolean;
    /** Default "Save anyway". */
    confirmLabel?: string;
    /**
     * A Block rule refused the save (409 DUPLICATE_RECORD): the same list, in red, with only "Go back" (no "Save
     * anyway"), so a refused save still shows which record it duplicates and links to it.
     */
    blocked?: boolean;
}

/** Outlined toolbar button (CLAUDE.md §3.1). */
const outlinedButtonSx = {
    textTransform: 'none',
    fontWeight: 600,
    fontSize: '0.85rem',
    minHeight: 40,
    px: 2,
    borderRadius: '8px',
    border: '1px solid var(--mui-palette-border-main)',
    color: 'var(--crm-slate-700)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover': {
        borderColor: 'var(--crm-blue-300)',
        backgroundColor: 'var(--mui-palette-primary-soft)',
        color: 'var(--crm-text-blue-700)',
    },
} as const;

/** Brand gradient with its own hover gradient (CLAUDE.md §2.D). */
const primaryButtonSx = {
    textTransform: 'none',
    fontWeight: 700,
    fontSize: '0.85rem',
    minHeight: 40,
    px: 2.4,
    borderRadius: '8px',
    color: '#ffffff',
    boxShadow: 'none',
    background: 'linear-gradient(135deg, var(--crm-fill-blue-700) 0%, var(--crm-fill-blue-600) 100%)',
    '&:hover': {
        background: 'linear-gradient(135deg, var(--crm-fill-blue-800) 0%, var(--crm-fill-blue-700) 100%)',
        boxShadow: '0 4px 14px rgb(var(--crm-accent-rgb) / 0.28)',
    },
} as const;

const openInNewTab = (href: string) => () => {
    window.open(href, '_blank', 'noopener');
};

function MatchItem({ match, showCode, onPick }: { match: DuplicateMatch; showCode: boolean; onPick?: () => void }) {
    const colors = getModuleColor(duplicateModuleColorKey(match.module));
    const Icon = DUPLICATE_MODULE_ICON[match.module];
    const visible = match.visible && Boolean(match.id);
    const href = visible && match.id ? DUPLICATE_MODULE_ROUTE[match.module](match.id) : '';
    const title = [showCode ? match.code : undefined, match.name].filter(Boolean).join(' · ');
    const details = visible
        ? [match.module !== 'organizations' ? match.organizationName : undefined, match.ownerName ? `Owner: ${match.ownerName}` : undefined]
              .filter(Boolean)
              .join(' • ')
        : '';
    return (
        <Box
            component="li"
            sx={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 1.25,
                p: 1.25,
                border: '1px solid var(--mui-palette-border-main)',
                borderRadius: '10px',
                backgroundColor: 'var(--mui-palette-background-paper)',
                flexWrap: { xs: 'wrap', sm: 'nowrap' },
            }}
        >
            <Box
                sx={{
                    width: 32,
                    height: 32,
                    borderRadius: '8px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: colors.soft,
                    border: `1px solid ${colors.border}`,
                    color: colors.main,
                    flexShrink: 0,
                }}
            >
                <Icon sx={{ fontSize: 18 }} />
            </Box>
            <Box sx={{ minWidth: 0, flex: 1 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                    {visible ? (
                        <RecordLink href={href} onOpen={openInNewTab(href)} sx={{ fontSize: '0.88rem', fontWeight: 700, wordBreak: 'break-word' }}>
                            {title}
                            <OpenInNewIcon sx={{ fontSize: 13, ml: 0.5, verticalAlign: '-2px' }} />
                        </RecordLink>
                    ) : (
                        <Typography sx={{ fontSize: '0.88rem', fontWeight: 600, fontStyle: 'italic', color: 'var(--mui-palette-text-secondary)', display: 'flex', alignItems: 'center', gap: 0.5 }}>
                            <VisibilityOffOutlinedIcon sx={{ fontSize: 15 }} />
                            {`${duplicateModuleWithArticle(match.module).replace(/^./, (c) => c.toUpperCase())} you can't open`}
                        </Typography>
                    )}
                    <Box
                        component="span"
                        sx={{
                            fontSize: '0.66rem',
                            fontWeight: 700,
                            color: colors.text,
                            backgroundColor: colors.soft,
                            border: `1px solid ${colors.border}`,
                            borderRadius: '999px',
                            px: 0.75,
                            lineHeight: 1.6,
                            whiteSpace: 'nowrap',
                        }}
                    >
                        {duplicateModuleChipLabel(match.module)}
                    </Box>
                </Box>
                {details && <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', wordBreak: 'break-word', mt: 0.25 }}>{details}</Typography>}
                <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', wordBreak: 'break-word', mt: 0.25 }}>
                    Matched on {matchedOnText(match)}
                </Typography>
            </Box>
            {onPick && (
                <Button onClick={onPick} sx={{ ...outlinedButtonSx, flexShrink: 0, ml: { xs: 'auto', sm: 0 } }}>
                    Use this one
                </Button>
            )}
        </Box>
    );
}

/**
 * "Possible duplicate" (DAT-01): the matches of a save's 409, one row per record (module chip, code and name linking
 * to the record in a new tab, organization and owner, the field that matched). A record the user can't open reads "A
 * contact you can't open", without a link. On a DUPLICATE_WARNING "Save anyway" resends the save with the
 * acknowledgement; on a DUPLICATE_RECORD (`blocked`) the save can't go through and only "Go back" is offered. "Go back"
 * keeps the form as it is. Full screen on phones; the list scrolls inside.
 */
export function DuplicateWarningDialog({ open, matches, moreCount = 0, onCancel, onConfirm, onPick, canPick, confirmLabel = 'Save anyway', blocked = false }: DuplicateWarningDialogProps) {
    const theme = useTheme();
    const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
    const showNumber = useShowRecordNumber();
    const plural = matches.length + moreCount > 1;
    return (
        <RaisedLayer>
            <Dialog
                open={open}
                onClose={onCancel}
                fullScreen={fullScreen}
                fullWidth
                maxWidth="sm"
                scroll="paper"
                aria-labelledby="duplicate-warning-title"
                slotProps={{
                    paper: {
                        sx: {
                            backgroundColor: 'var(--mui-palette-background-paper)',
                            backgroundImage: 'none',
                            borderRadius: fullScreen ? 0 : '14px',
                            border: fullScreen ? 'none' : '1px solid var(--mui-palette-border-main)',
                        },
                    },
                }}
            >
                <DialogTitle
                    id="duplicate-warning-title"
                    component="div"
                    sx={{ display: 'flex', alignItems: 'center', gap: 1.25, py: 1.75, px: { xs: 2, sm: 3 }, borderBottom: '1px solid var(--mui-palette-border-light)' }}
                >
                    <Box
                        sx={{
                            width: 36,
                            height: 36,
                            borderRadius: '10px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: blocked ? 'var(--mui-palette-error-soft)' : 'var(--mui-palette-warning-soft)',
                            border: blocked ? '1px solid var(--mui-palette-error-softBorder)' : '1px solid var(--mui-palette-warning-softBorder)',
                            color: blocked ? 'var(--mui-palette-error-main)' : 'var(--crm-amber-700)',
                            flexShrink: 0,
                        }}
                    >
                        {blocked ? <ErrorOutlineRoundedIcon sx={{ fontSize: 20 }} /> : <WarningAmberRoundedIcon sx={{ fontSize: 20 }} />}
                    </Box>
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography component="h2" sx={{ fontSize: '1.02rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>
                            {blocked ? 'Already in CRM' : plural ? 'Possible duplicates' : 'Possible duplicate'}
                        </Typography>
                        <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)' }}>
                            {blocked
                                ? `${plural ? 'These records already use' : 'This record already uses'} a value that must be unique, so this can't be saved. Change the value or open the existing record.`
                                : `${plural ? 'These records look like the one you are saving.' : 'This record looks like the one you are saving.'} You can still save; the save is recorded in the audit log.`}
                        </Typography>
                    </Box>
                </DialogTitle>
                <DialogContent sx={{ px: { xs: 2, sm: 3 }, pt: '16px !important', pb: 2 }}>
                    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                        {matches.map((match) => {
                            const series = DUPLICATE_MODULE_SERIES[match.module];
                            const pickable = Boolean(onPick) && match.visible && Boolean(match.id) && (canPick ? canPick(match) : true);
                            return (
                                <MatchItem
                                    key={match.ref}
                                    match={match}
                                    showCode={Boolean(series && showNumber(series))}
                                    onPick={pickable ? () => onPick?.(match) : undefined}
                                />
                            );
                        })}
                    </Box>
                    {moreCount > 0 && (
                        <Typography sx={{ mt: 1, fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)' }}>
                            And {moreCount} more {moreCount === 1 ? 'record' : 'records'}.
                        </Typography>
                    )}
                </DialogContent>
                <DialogActions sx={{ px: { xs: 2, sm: 3 }, py: 1.5, gap: 1, borderTop: '1px solid var(--mui-palette-border-light)', flexWrap: 'wrap' }}>
                    <Button onClick={onCancel} sx={outlinedButtonSx} autoFocus={blocked}>
                        Go back
                    </Button>
                    {!blocked && (
                        <Button onClick={onConfirm} variant="contained" sx={primaryButtonSx} autoFocus>
                            {confirmLabel}
                        </Button>
                    )}
                </DialogActions>
            </Dialog>
        </RaisedLayer>
    );
}
