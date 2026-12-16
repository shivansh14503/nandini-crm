'use client';

import React from 'react';
import { Box, Typography, type SxProps, type Theme } from '@mui/material';
import { useIsSectionDeleted, useSectionLabelOverride } from '@/context/FormConfigContext';

/**
 * Section cards: every titled section of a form tab, a record's view tab, the Form Builder preview and Convert Lead
 * sits in its own rounded card with a tinted header strip (icon + title), with a gap between cards, so sections of
 * the same tab read as separate blocks. The tokens below are the single source for that look (light and dark).
 */
export const SECTION_CARD_RADIUS = '12px';

/** Gap between two section cards that follow each other (theme spacing units). */
export const SECTION_CARD_GAP = { xs: 2, md: 2.5 } as const;

/**
 * Selector for "this element has an element before it in the same column" (same match as `:not(:first-child)`).
 * Emotion flags `:first-child` / `:nth-child` as unsafe for server-side rendering, so the gap rules use this
 * adjacent-sibling selector instead.
 */
export const AFTER_SIBLING_SELECTOR = '* + &';

export const sectionCardSx = {
    minWidth: 0,
    borderRadius: SECTION_CARD_RADIUS,
    border: '1px solid var(--mui-palette-border-main)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
    // A card that follows another element in the same column keeps a clear gap from it.
    [AFTER_SIBLING_SELECTOR]: { mt: SECTION_CARD_GAP },
} as const;

export const sectionCardHeaderSx = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    columnGap: 1.5,
    rowGap: 0.5,
    minWidth: 0,
    minHeight: 50,
    px: { xs: 1.5, sm: 2, md: 2.5 },
    py: 1.25,
    // Between the subtle and hover surfaces: visible on white (light) and on the dark paper, without shouting.
    backgroundColor: 'color-mix(in srgb, var(--mui-palette-background-hover) 70%, var(--mui-palette-background-subtle))',
    borderBottom: '1px solid var(--mui-palette-border-light)',
    borderTopLeftRadius: SECTION_CARD_RADIUS,
    borderTopRightRadius: SECTION_CARD_RADIUS,
} as const;

export const sectionCardIconSx = {
    width: 28,
    height: 28,
    flexShrink: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '8px',
    color: 'var(--crm-text-blue-600)',
    backgroundColor: 'var(--mui-palette-primary-soft)',
    border: '1px solid var(--mui-palette-primary-softBorder)',
    '& .MuiSvgIcon-root': { fontSize: 17 },
} as const;

/**
 * Section names always show in capital letters (CRM-579), through CSS only: the name stays stored as typed (Form
 * Builder renames, saved layouts), screen readers and copy keep the typed case. Every section title (form and view
 * section cards, Form Builder section headings, drawer section cards) spreads this, so new sections follow it.
 */
export const sectionTitleCaseSx = {
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
} as const;

export const sectionCardTitleSx = {
    flex: 1,
    minWidth: 0,
    fontWeight: 700,
    color: 'var(--mui-palette-text-primary)',
    fontSize: '0.8rem',
    ...sectionTitleCaseSx,
    lineHeight: 1.35,
    overflowWrap: 'anywhere',
} as const;

export const sectionCardBodySx = {
    minWidth: 0,
    p: { xs: 1.5, sm: 2, md: 2.5 },
} as const;

export interface SectionCardProps {
    /** Section title shown in the header strip; with no title (and no icon / action) the card has no header. */
    label?: React.ReactNode;
    icon?: React.ReactNode;
    /** Optional control at the right end of the header strip. */
    action?: React.ReactNode;
    children?: React.ReactNode;
    sx?: SxProps<Theme>;
    headerSx?: SxProps<Theme>;
    contentSx?: SxProps<Theme>;
    /** Side-by-side cards (a grid or flex row with its own gap): no top margin after the previous card. */
    noGap?: boolean;
}

/** One section in its own card. Presentational: use {@link FormSection} inside record forms. */
export function SectionCard({ label, icon, action, children, sx, headerSx, contentSx, noGap }: SectionCardProps) {
    const hasHeader = Boolean(label || icon || action);
    return (
        <Box component="section" className="crm-section-card" sx={[sectionCardSx, noGap === true && { [AFTER_SIBLING_SELECTOR]: { mt: 0 } }, ...(Array.isArray(sx) ? sx : [sx])]}>
            {hasHeader && (
                <Box className="crm-section-card-header" sx={[sectionCardHeaderSx, ...(Array.isArray(headerSx) ? headerSx : [headerSx])]}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flex: '1 1 auto', minWidth: 0 }}>
                        {icon && <Box sx={sectionCardIconSx}>{icon}</Box>}
                        {typeof label === 'string' ? (
                            <Typography component="h3" variant="subtitle2" sx={sectionCardTitleSx}>
                                {label}
                            </Typography>
                        ) : (
                            <Box sx={{ flex: 1, minWidth: 0 }}>{label}</Box>
                        )}
                    </Box>
                    {action && <Box sx={{ display: 'flex', alignItems: 'center', minWidth: 0, maxWidth: '100%' }}>{action}</Box>}
                </Box>
            )}
            <Box className="crm-section-card-body" sx={[sectionCardBodySx, ...(Array.isArray(contentSx) ? contentSx : [contentSx])]}>
                {children}
            </Box>
        </Box>
    );
}

export interface FormSectionProps extends Omit<SectionCardProps, 'label'> {
    /** The section name the form hard-codes; an admin rename (Form Builder) replaces it. */
    label: string;
}

/**
 * A built-in section of a record form (create, edit and view). Inside a FormConfigProvider an admin-renamed section
 * shows its new name; a section the admin deleted (or emptied by moving its fields elsewhere) loses its card and
 * heading, but its children stay rendered (each field hides or moves on its own), exactly as the old heading +
 * divider layout behaved.
 */
export function FormSection({ label: baseLabel, ...rest }: FormSectionProps) {
    const label = useSectionLabelOverride(baseLabel);
    const deleted = useIsSectionDeleted(baseLabel);
    if (deleted) return <>{rest.children}</>;
    return <SectionCard label={label} {...rest} />;
}
