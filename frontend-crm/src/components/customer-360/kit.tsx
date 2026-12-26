'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import type { SvgIconComponent } from '@mui/icons-material';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import IntegrationInstructionsOutlinedIcon from '@mui/icons-material/IntegrationInstructionsOutlined';
import MailOutlinedIcon from '@mui/icons-material/MailOutlined';
import { Box } from '@mui/material';
import { TypeIconGlyph } from '@/components/activities/ActivityBadges';
import { dash, focusRing, HOVER, stillSx, type, wash, type Sx } from '@/components/dashboards/kit/dash';
import { SEARCH_CATEGORY_META } from '@/components/search/searchCategories';
import { recordHref } from '@/components/settings/audit-log/auditLogUi';
import { getModuleColor } from '@/theme/moduleColors';
import type { Module360, Record360 } from '@/types/customer360.types';

/** The small pieces of the 360 tab's cards. */

/** Side padding of a card's rows. */
export const PAD = '16px';
/** A row that needs attention. */
export const lateRowSx: Sx = { backgroundColor: wash(dash.warn, 8) };

const ICONS: Readonly<Record<Exclude<Module360, 'activities'>, SvgIconComponent>> = {
    organizations: SEARCH_CATEGORY_META.organizations.Icon,
    contacts: SEARCH_CATEGORY_META.contacts.Icon,
    opportunities: SEARCH_CATEGORY_META.opportunities.Icon,
    quotations: SEARCH_CATEGORY_META.quotations.Icon,
    contracts: SEARCH_CATEGORY_META.contracts.Icon,
    tickets: SEARCH_CATEGORY_META.tickets.Icon,
    leads: SEARCH_CATEGORY_META.leads.Icon,
    'development-projects': IntegrationInstructionsOutlinedIcon,
};

const GLYPH = { fontSize: 17 } as const;

/** What a row is about, in its module's tint. `type`: the icon of an activity's Followup Type. `mail`: an email, whatever it is written on. */
export function RecordTile({ module, type: activityType = null, mail = false }: { module: Module360; type?: string | null; mail?: boolean }) {
    const color = getModuleColor(mail ? 'contacts' : module);
    const Icon = module === 'activities' ? EventNoteOutlinedIcon : ICONS[module];
    return (
        <Box aria-hidden sx={{ width: 30, height: 30, borderRadius: '8px', display: 'grid', placeItems: 'center', flexShrink: 0, color: color.main, backgroundColor: color.soft }}>
            {mail ? <MailOutlinedIcon sx={GLYPH} /> : activityType ? <TypeIconGlyph iconKey={activityType} sx={GLYPH} /> : <Icon sx={GLYPH} />}
        </Box>
    );
}

/** A record's name in a row, linked to its page. */
export function RecordTitle({ record: { module, id }, children, sx }: { record: Record360; children: ReactNode; sx?: Sx }) {
    return (
        <Box
            component={Link}
            href={recordHref(module, id) ?? ''}
            sx={{ color: dash.ink, textDecoration: 'none', borderRadius: '4px', overflowWrap: 'anywhere', transition: `color ${HOVER}`, '&:hover': { color: 'var(--crm-text-blue-700)', textDecoration: 'underline' }, ...focusRing, ...stillSx, ...sx }}
        >
            {children}
        </Box>
    );
}

/** At most two lines: a long title is cut, and its tooltip says all of it. */
export const twoLines: Sx = { display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' };

/** A card's one line when it has nothing to show. */
export const Nothing = ({ children }: { children: ReactNode }) => <Box sx={{ ...type.label, color: dash.muted, px: PAD, py: '18px' }}>{children}</Box>;

/** At the right end of a card's heading: what its right column is. */
export const Aside = ({ children }: { children: ReactNode }) => (
    <Box component="span" sx={{ fontSize: '0.75rem', color: dash.ink2 }}>
        {children}
    </Box>
);

/** The end of a list that shows only its first rows. */
export const listEndSx: Sx = { display: 'flex', justifyContent: 'center', borderTop: `1px solid ${dash.line}`, pb: '4px' };

/** Rows with a line between them. */
export const listSx: Sx = { listStyle: 'none', m: 0, p: 0, '& > li:not(:first-of-type)': { borderTop: `1px solid ${dash.line}` } };
