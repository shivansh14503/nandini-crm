'use client';

import { createContext, useContext, type ReactNode } from 'react';
import Link from 'next/link';
import { Box } from '@mui/material';
import { dash, ellipsis, focusRing, HOVER, staleSx, tnum, type, type Sx } from './dash';

/** What the board says about the dashlet a card is, in the card's own heading. */
export interface DashletHead {
    /** What it is called on this board. */
    name: string;
    /** What it shows, in a sentence: the name's tooltip. */
    about?: string;
    /** What it is narrowed to besides the page: small chips after its name. */
    notes?: ReactNode;
    /** What can be done with it, at the right end. */
    tools?: ReactNode;
}

const HeadContext = createContext<DashletHead | null>(null);
/** Around a dashlet: whatever card it draws takes its name, its notes and its tools from here. */
export const DashletHeadProvider = ({ head, children }: { head: DashletHead; children: ReactNode }) => <HeadContext value={head}>{children}</HeadContext>;
/** What a card is called: the name the dashlet was given, else the panel's own. */
export const useCardName = (title: string): string => useContext(HeadContext)?.name ?? title;

export interface CardHeadingProps {
    /** What the panel is called where no board gives it a name. */
    title: string;
    /** The page that shows all of it: the name leads there. */
    href?: string;
    /** What it shows, in the name's tooltip; a dashlet of the library brings its own words (`DashletHead.about`). */
    tip?: string;
    /** A figure that belongs to the heading: `46 · ₹84.2L`. */
    figure?: ReactNode;
    /** A word on what the people or the period picked didn't reach. */
    notes?: ReactNode;
    /** At the right end, before the tools: a segmented control, a legend, a button. It goes under the name where there is no room beside it. */
    aside?: ReactNode;
    /** Old numbers while others are being read: the figure is one of them. */
    stale?: boolean;
    sx?: Sx;
}

/** What goes under the name where there is no room beside it. The tools stand beside the first line only: under it there is all of the card (less its side padding and border). */
const besideSx: Sx = { display: 'flex', alignItems: 'center', flexShrink: 0, maxWidth: { xs: 'calc(100cqw - 34px)', md: 'calc(100cqw - 42px)' } };

/** The heading of a card: its name, what belongs to it, and what can be done with it, which stays at the top right. */
export function CardHeading({ title, href, tip, figure, notes, aside, stale = false, sx }: CardHeadingProps) {
    const head = useContext(HeadContext);
    const name = head?.name ?? title;
    // Never the name over itself: a list nobody named is called what it shows.
    const says = [head?.about, tip].flatMap((text) => text?.split('\n') ?? []).filter((line) => line !== name).join('\n') || undefined;
    return (
        <Box sx={{ minHeight: 32, display: 'flex', alignItems: 'flex-start', gap: '8px', ...sx }}>
            {/* What stands aside is at the right end, or, on a line of its own, at the left. */}
            <Box sx={{ flex: 1, minWidth: 0, minHeight: 32, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: '10px', rowGap: '6px' }}>
                <Box sx={{ minWidth: 0, maxWidth: '100%', display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: '10px', rowGap: '6px' }}>
                    {/* In line with the tools, also when what stands beside it goes under it. */}
                    <Box component="h2" sx={{ m: 0, minHeight: 32, display: 'flex', alignItems: 'center', minWidth: 0, maxWidth: '100%', ...type.title }}>
                        {href ? (
                            <Box
                                component={Link}
                                href={href}
                                data-tip={says}
                                data-tip-cut
                                sx={{ ...ellipsis, display: 'block', color: 'inherit', textDecoration: 'none', borderRadius: '6px', transition: `color ${HOVER}`, '&:hover': { color: 'var(--crm-text-blue-700)' }, ...focusRing }}
                            >
                                {name}
                            </Box>
                        ) : (
                            <Box component="span" data-tip={says} data-tip-cut sx={{ ...ellipsis, display: 'block' }}>
                                {name}
                            </Box>
                        )}
                    </Box>
                    {figure && <Box sx={{ ...type.label, ...tnum, color: dash.muted, ...staleSx(stale) }}>{figure}</Box>}
                    <Box sx={{ ...besideSx, flexWrap: 'wrap', gap: '6px 10px', '&:empty': { display: 'none' } }}>
                        {head?.notes}
                        {notes}
                    </Box>
                </Box>
                {aside && <Box sx={{ ...besideSx, gap: 1 }}>{aside}</Box>}
            </Box>
            {head?.tools}
        </Box>
    );
}
