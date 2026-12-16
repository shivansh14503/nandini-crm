'use client';

import React from 'react';
import { Box, Tooltip } from '@mui/material';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import ErrorOutlineRoundedIcon from '@mui/icons-material/ErrorOutlineRounded';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import type { DupAction } from '@/lib/duplicates/rules';
import type { ExistingRecordMatch } from '@/services/lead.service';
import type { DuplicateMatch } from '@/types/duplicates.types';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { getModuleColor } from '@/theme/moduleColors';
import {
    DUPLICATE_MODULE_ICON,
    duplicateModuleColorKey,
    DUPLICATE_MODULE_ROUTE,
    DUPLICATE_MODULE_SERIES,
    duplicateModuleChipLabel,
    duplicateModuleWithArticle,
    strongestAction,
    toRecordMatchView,
    type RecordMatchView,
} from './duplicateMatchDisplay';

export interface ExistingRecordMatchesProps {
    /** Duplicate-rules matches (DAT-01), or the legacy lookup's shape. */
    matches: readonly (DuplicateMatch | ExistingRecordMatch)[];
    /** Header line, e.g. "Mobile already in CRM". Matches that are only hints (Allow) read "Similar:". */
    title?: React.ReactNode;
    /** Show "Matched on …" under each record (the admin test panel). */
    showMatchedOn?: boolean;
}

/** Colours of the note by its strongest action: Block red, Warn amber, Allow muted. Theme tokens only. */
const TONE: Record<DupAction, { border: string; strip: string; background: string; text: string; hover: string; Icon: typeof WarningAmberRoundedIcon }> = {
    block: {
        border: 'var(--mui-palette-error-softBorder)',
        strip: 'var(--mui-palette-error-main)',
        background: 'var(--mui-palette-error-soft)',
        text: 'var(--mui-palette-error-main)',
        hover: 'color-mix(in srgb, var(--mui-palette-error-main) 10%, transparent)',
        Icon: ErrorOutlineRoundedIcon,
    },
    warn: {
        border: 'var(--crm-amber-100)',
        strip: 'var(--crm-amber-500)',
        background: 'var(--mui-palette-warning-soft)',
        text: 'var(--crm-amber-700)',
        hover: 'var(--crm-amber-100)',
        Icon: WarningAmberRoundedIcon,
    },
    allow: {
        border: 'var(--mui-palette-border-main)',
        strip: 'var(--mui-palette-border-strong)',
        background: 'var(--mui-palette-background-subtle)',
        text: 'var(--mui-palette-text-muted)',
        hover: 'var(--mui-palette-background-hover)',
        Icon: InfoOutlinedIcon,
    },
};

function MatchRow({ view, hover, showCode, showMatchedOn }: { view: RecordMatchView; hover: string; showCode: boolean; showMatchedOn: boolean }) {
    const Icon = DUPLICATE_MODULE_ICON[view.module];
    const colors = getModuleColor(duplicateModuleColorKey(view.module));
    const details = view.visible
        ? [showCode ? view.code : undefined, view.module !== 'organizations' ? view.organizationName : undefined, view.ownerName ? `Owner: ${view.ownerName}` : undefined]
              .filter(Boolean)
              .join(' • ')
        : '';
    const chip = (
        <Box
            component="span"
            sx={{
                fontSize: '0.62rem',
                fontWeight: 700,
                color: colors.text,
                backgroundColor: colors.soft,
                border: `1px solid ${colors.border}`,
                borderRadius: '999px',
                px: 0.75,
                lineHeight: 1.5,
                whiteSpace: 'nowrap',
            }}
        >
            {duplicateModuleChipLabel(view.module)}
        </Box>
    );
    const body = (
        <>
            <Icon sx={{ fontSize: 16, mt: '1px', flexShrink: 0, color: colors.main }} />
            <Box component="span" sx={{ display: 'block', minWidth: 0, flex: 1 }}>
                <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
                    <Box
                        component="span"
                        className="existing-record-name"
                        sx={{
                            fontSize: '0.78rem',
                            fontWeight: view.visible ? 700 : 500,
                            fontStyle: view.visible ? 'normal' : 'italic',
                            color: view.visible ? 'var(--crm-slate-900)' : 'var(--mui-palette-text-secondary)',
                            wordBreak: 'break-word',
                            lineHeight: 1.35,
                        }}
                    >
                        {view.visible ? view.name : `${duplicateModuleWithArticle(view.module).replace(/^./, (c) => c.toUpperCase())} you can't open`}
                    </Box>
                    {chip}
                </Box>
                {details && (
                    <Box component="span" sx={{ display: 'block', fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)', wordBreak: 'break-word', lineHeight: 1.35 }}>
                        {details}
                    </Box>
                )}
                {showMatchedOn && view.matchedOn && (
                    <Box component="span" sx={{ display: 'block', fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)', wordBreak: 'break-word', lineHeight: 1.35 }}>
                        Matched on {view.matchedOn}
                    </Box>
                )}
            </Box>
        </>
    );

    if (!view.visible || !view.id) {
        return (
            <Box component="span" sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.75, px: 1, py: 0.5 }}>
                {body}
                <VisibilityOffOutlinedIcon sx={{ fontSize: 14, mt: '2px', flexShrink: 0, color: 'var(--mui-palette-text-muted)' }} />
            </Box>
        );
    }
    const noun = duplicateModuleChipLabel(view.module).toLowerCase();
    return (
        <Tooltip title={`View ${noun} (new tab)`} placement="bottom-start">
            <Box
                component="a"
                href={DUPLICATE_MODULE_ROUTE[view.module](view.id)}
                target="_blank"
                rel="noopener"
                aria-label={`View ${noun} ${view.name ?? ''} in a new tab`}
                sx={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 0.75,
                    px: 1,
                    py: 0.5,
                    textDecoration: 'none',
                    color: 'inherit',
                    cursor: 'pointer',
                    '&:hover, &:focus-visible': { backgroundColor: hover, outline: 'none' },
                    '&:hover .existing-record-name': { color: 'var(--crm-text-blue-700)', textDecoration: 'underline' },
                    '&:hover .existing-record-open': { color: 'var(--mui-palette-primary-main)' },
                }}
            >
                {body}
                <OpenInNewIcon className="existing-record-open" sx={{ fontSize: 14, mt: '2px', flexShrink: 0, color: 'var(--mui-palette-text-secondary)' }} />
            </Box>
        </Tooltip>
    );
}

/**
 * "Already in CRM" note listing the records that already use a value (mobile, email, GST Number…). Its colour follows the
 * strongest action: red when a rule blocks the save, amber when it warns, muted for Allow hints ("Similar:"). Each
 * record links to its view page (new tab, so the form being filled isn't lost); a record the user can't open reads
 * "A contact you can't open", without a link. Built from spans only, so it can sit inside a field's helper text.
 */
export function ExistingRecordMatches({ matches, title = 'Already in CRM', showMatchedOn = false }: ExistingRecordMatchesProps) {
    const showNumber = useShowRecordNumber();
    const views = React.useMemo(() => matches.map(toRecordMatchView), [matches]);
    if (views.length === 0) return null;
    const action = strongestAction(views.map((v) => v.action));
    const tone = TONE[action];
    const ToneIcon = tone.Icon;
    return (
        <Box
            component="span"
            role="status"
            sx={{
                display: 'block',
                mt: 0.5,
                border: `1px solid ${tone.border}`,
                borderLeft: `3px solid ${tone.strip}`,
                borderRadius: '6px',
                backgroundColor: tone.background,
                overflow: 'hidden',
            }}
        >
            <Box
                component="span"
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 0.5,
                    px: 1,
                    pt: 0.5,
                    fontSize: '0.66rem',
                    fontWeight: 700,
                    letterSpacing: '0.05em',
                    textTransform: 'uppercase',
                    color: tone.text,
                }}
            >
                <ToneIcon sx={{ fontSize: 14 }} />
                {action === 'allow' ? 'Similar:' : title}
            </Box>
            <Box component="span" sx={{ display: 'block', py: 0.25 }}>
                {views.map((view) => {
                    const series = DUPLICATE_MODULE_SERIES[view.module];
                    return <MatchRow key={view.key} view={view} hover={tone.hover} showCode={Boolean(series && showNumber(series))} showMatchedOn={showMatchedOn} />;
                })}
            </Box>
        </Box>
    );
}
