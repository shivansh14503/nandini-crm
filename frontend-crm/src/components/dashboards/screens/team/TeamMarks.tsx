'use client';

import type { ReactNode } from 'react';
import type { SvgIconComponent } from '@mui/icons-material';
import AssignmentLateOutlinedIcon from '@mui/icons-material/AssignmentLateOutlined';
import BeachAccessOutlinedIcon from '@mui/icons-material/BeachAccessOutlined';
import PauseCircleOutlinedIcon from '@mui/icons-material/PauseCircleOutlined';
import TrendingDownIcon from '@mui/icons-material/TrendingDown';
import { Box } from '@mui/material';
import type { TeamFlag, TeamRowDto, TeamScreenDto } from '@/types/dashboardScreens.types';
import { dash, HOVER, hueText, plainButton, srOnly, tint, tnum, type Sx } from '../../kit/dash';
import { useDesk } from '../../records/desk';
import { flagsIn, isOver, problemTip, type TeamColumn, type TeamFact } from './teamFigures';

interface FlagFace {
    label: string;
    Icon: SvgIconComponent;
    tone: 'warn' | 'bad';
    rule: string;
}
/** The problems a person can have, in the order they are named. */
export const TEAM_FLAGS: Readonly<Record<TeamFlag, FlagFace>> = {
    behind: { label: 'Behind', Icon: TrendingDownIcon, tone: 'warn', rule: 'More than a tenth of a goal under an even pace' },
    overdue: { label: 'Overdue', Icon: AssignmentLateOutlinedIcon, tone: 'bad', rule: 'Five or more overdue' },
    silent: { label: 'Silent', Icon: PauseCircleOutlinedIcon, tone: 'warn', rule: 'Nothing done on the last two working days' },
};
export const TEAM_FLAG_KEYS = Object.keys(TEAM_FLAGS) as TeamFlag[];
const MISSED: FlagFace = { ...TEAM_FLAGS.behind, label: 'Missed', rule: 'More than a tenth short of a goal' };
/** What a problem is called over a period: once that is `over`, nobody can catch up with a goal any more. */
export const flagFace = (flag: TeamFlag, over: boolean): FlagFace => (over && flag === 'behind' ? MISSED : TEAM_FLAGS[flag]);

/** A word or a number in the colour of its problem, on a patch of it: seen without the colour too. */
const patchSx = (tone: 'warn' | 'bad'): Sx => ({ color: hueText(tone), backgroundColor: tint(dash[tone], tone === 'bad' ? 11 : 16), fontWeight: 600 });
/** The same for a number that can be pressed. */
export const tonedSx = (tone: 'warn' | 'bad' | undefined): Sx => (tone ? { ...patchSx(tone), '&:hover': { backgroundColor: tint(dash[tone], 24) } } : {});

export interface FactMarkProps {
    fact: TeamFact;
    children: ReactNode;
    sx?: Sx;
}

/** A number, with what else is drawn of it, that opens the records it counts. One that counts nothing only has its tooltip. */
export function FactMark({ fact: { value, tip, say, ask }, children, sx }: FactMarkProps) {
    const desk = useDesk();
    return (
        <Box
            component={value ? 'button' : 'span'}
            {...(value ? { type: 'button' as const, 'aria-label': say, onClick: () => desk.show(ask) } : {})}
            data-tip={tip}
            sx={{
                ...(value ? { ...plainButton, transition: `background-color ${HOVER}`, '&:hover': { backgroundColor: tint(dash.accent, 9) } } : { color: dash.muted }),
                display: 'inline-flex',
                alignItems: 'center',
                verticalAlign: 'middle',
                borderRadius: '8px',
                whiteSpace: 'nowrap',
                ...tnum,
                ...sx,
            }}
        >
            {children}
        </Box>
    );
}

/** The place of a figure that isn't open to the viewer. */
export const NotOpen = ({ sx }: { sx?: Sx }) => (
    <Box component="span" data-tip="Not open to you" sx={{ display: 'inline-block', width: 28, height: 20, borderRadius: '6px', verticalAlign: 'middle', backgroundColor: dash.soft, ...sx }}>
        <Box component="span" sx={srOnly}>
            Not open to you
        </Box>
    </Box>
);

/** Problems named beside a person; the ones past these two are in the tooltip of a `+1`. */
const NAMED = 2;

export interface ProblemChipsProps {
    row: TeamRowDto;
    /** The columns of the table the person stands in. */
    columns: readonly TeamColumn[];
    data: Pick<TeamScreenDto, 'workdays' | 'day' | 'period'>;
}

/** What a person needs help with. Someone on leave has only that said: their problems are their work's, not theirs. */
export function ProblemChips({ row, columns, data }: ProblemChipsProps) {
    if (row.person.away) return <Chip label="On leave" Icon={BeachAccessOutlinedIcon} tip="On leave" />;
    const flags = flagsIn(row, columns);
    const [named, rest] = [flags.slice(0, NAMED), flags.slice(NAMED)];
    const faceOf = (flag: TeamFlag) => flagFace(flag, isOver(data));
    return (
        <>
            {named.map((flag) => (
                <Chip key={flag} {...faceOf(flag)} tip={problemTip(flag, row, data)} />
            ))}
            {rest.length > 0 && <Chip label={`+${rest.length}`} say={rest.map((flag) => faceOf(flag).label).join(', ')} tip={rest.map((flag) => `${faceOf(flag).label}\n${problemTip(flag, row, data)}`).join('\n')} />}
        </>
    );
}

interface ChipProps {
    label: string;
    /** The label for screen readers, where it is a number only. */
    say?: string;
    Icon?: SvgIconComponent;
    tone?: 'warn' | 'bad';
    tip: string;
}

/** An icon and a word; where the card has no room for the word, the icon (`.word` is hidden by the table). */
function Chip({ label, say = label, Icon, tone, tip }: ChipProps) {
    return (
        <Box
            component="span"
            role="img"
            aria-label={say}
            data-tip={tip}
            sx={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                height: 22,
                px: '7px',
                borderRadius: '7px',
                fontSize: '0.75rem',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                ...(tone ? patchSx(tone) : { color: dash.muted, backgroundColor: dash.soft, fontWeight: 500 }),
            }}
        >
            {Icon && <Icon aria-hidden sx={{ fontSize: 14 }} />}
            {Icon ? <span className="word">{label}</span> : label}
        </Box>
    );
}
