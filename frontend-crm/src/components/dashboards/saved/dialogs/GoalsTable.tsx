'use client';

import { memo, useId, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import GroupOutlinedIcon from '@mui/icons-material/GroupOutlined';
import { Box } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import type { GoalMetricKey, GoalTargetsDto } from '@/types/dashboard.types';
import { dash, ellipsis, focusRing, HOVER, stillSx, tint, tnum, type, type Sx } from '../../kit/dash';
import { Figure } from '../../kit/Figure';
import { exactFigure, plural } from '../../kit/numbers';
import { Ghost } from '../../kit/States';
import { boxText, goalProblem, groupedGoal, pastedCells, readGoal, type Fill, type GoalMetric, type GoalPerson, type TypedGoals } from './goalText';

export interface GoalsTableProps {
    ref: Ref<HTMLDivElement>;
    goals: GoalTargetsDto;
    /** The people listed: all of them, or those searched for. */
    people: readonly GoalPerson[];
    /** Said when nobody is listed. */
    nobody: string;
    /** What was typed, by username, and for everyone. */
    typed: Readonly<Record<string, TypedGoals | undefined>>;
    everyone: TypedGoals;
    /** What everyone without a goal gets, by figure. */
    fill: Fill;
    /** By figure: all goals added up, and how many have none. */
    totals: readonly number[];
    empty: readonly number[];
    /** Null for everyone. Undefined text puts a box back to what it was. */
    onType: (username: string | null, metric: GoalMetricKey, text: string | undefined) => void;
}

/** A box by its row (0 = "Same for everyone", then the people listed) and its column, if it can be typed in. */
export const boxAt = (table: HTMLElement | null, row: number, column: number) => table?.querySelector<HTMLInputElement>(`[data-box="${row}:${column}"]:not(:disabled)`) ?? null;
const placeOf = (target: EventTarget) => (target instanceof HTMLElement && target.dataset.box ? target.dataset.box.split(':').map(Number) : null);

const COUNTED: Readonly<Record<GoalMetricKey, string>> = {
    won: 'Grand Total of the opportunities won in the month',
    leads: 'Leads created in the month',
    activities: 'Activities of the month that were completed',
};

const widthOf = ({ money }: GoalMetric) => `minmax(0, ${money ? 1.45 : 1}fr)`;
/** On a phone a person's name takes a line of its own, with the boxes under it. */
const columnsOf = (metrics: readonly GoalMetric[]) => ({ xs: metrics.map(widthOf).join(' '), sm: ['minmax(150px, 1.7fr)', ...metrics.map(widthOf)].join(' ') });
const rowSx: Sx = { display: 'grid', alignItems: 'center', columnGap: { xs: '8px', sm: '10px' }, rowGap: '6px' };
const headSx: Sx = { gridColumn: { xs: '1 / -1', sm: 'auto' }, alignSelf: 'start', minHeight: { sm: 36 }, display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 };
/** As high as everyone listed, or as the screen lets it be: searching for people doesn't make the dialog jump. */
const listHeight = (people: number) => ({ xs: `min(${people * 101}px, 100dvh - 372px)`, sm: `min(${people * 49}px, 100dvh - 334px)` });

/**
 * The goals of a team as a spreadsheet: Tab goes across, Enter and the arrow keys go down and up a column, Escape puts a
 * box back, and a block copied from a spreadsheet fills the boxes from the one it is pasted into.
 */
export function GoalsTable({ ref, goals, people, nobody, typed, everyone, fill, totals, empty, onType }: GoalsTableProps) {
    const { metrics } = goals;
    const columns = columnsOf(metrics);
    const count = goals.people.length;
    const names = goals.people.map((person) => person.name);

    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        const place = placeOf(event.target);
        const enter = event.key === 'Enter';
        const step = event.key === 'ArrowDown' || (enter && !event.shiftKey) ? 1 : event.key === 'ArrowUp' || enter ? -1 : 0;
        if (!place || !step || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey || (event.shiftKey && !enter)) return;
        event.preventDefault();
        const table = event.currentTarget;
        const [row, column] = place;
        const next = boxAt(table, row + step, column);
        // Enter at the foot of a column goes on at the head of the next one, and in the end to the button that saves.
        if (next || !enter || step < 0) next?.focus();
        else (boxAt(table, 1, column + 1) ?? table.closest('form')?.querySelector<HTMLElement>('button[type="submit"]'))?.focus();
    };
    const onPaste = (event: ClipboardEvent<HTMLElement>) => {
        const place = placeOf(event.target);
        const cells = place && pastedCells(event.clipboardData.getData('text'));
        if (!cells) return;
        event.preventDefault();
        const [row, column] = place;
        for (const [down, line] of cells.entries()) {
            const username = row === 0 ? null : people[row - 1 + down]?.username;
            if (username === undefined || (row === 0 && down > 0)) break;
            line.forEach((text, across) => metrics[column + across] && onType(username, metrics[column + across].key, text));
        }
    };

    return (
        <Box ref={ref} role="table" aria-label="Monthly goals" onKeyDown={onKeyDown} onPaste={onPaste} sx={{ minWidth: 0 }}>
            <Box role="row" sx={{ ...rowSx, gridTemplateColumns: columns, display: { xs: 'none', sm: 'grid' }, position: 'sticky', top: 0, zIndex: 2, height: 36, backgroundColor: dash.card }}>
                <Box role="columnheader" sx={type.small}>
                    Person
                </Box>
                {metrics.map((metric) => (
                    <Box key={metric.key} role="columnheader" sx={{ minWidth: 0, display: 'flex', justifyContent: 'flex-end' }}>
                        <Box component="span" tabIndex={0} data-tip={`${metric.label}\n${COUNTED[metric.key]}, by Assigned To`} sx={{ ...type.small, ...ellipsis, px: '11px', py: '4px', borderRadius: '8px', cursor: 'help', ...focusRing }}>
                            {metric.label}
                        </Box>
                    </Box>
                ))}
            </Box>

            <Box role="row" sx={{ ...rowSx, gridTemplateColumns: columns, mx: '-10px', px: '10px', py: { xs: '10px', sm: '7px' }, borderRadius: '12px', backgroundColor: dash.soft }}>
                <Box role="rowheader" sx={headSx}>
                    <Box component="span" aria-hidden sx={{ width: 26, height: 26, borderRadius: '50%', display: 'grid', placeItems: 'center', flexShrink: 0, color: dash.muted, backgroundColor: dash.card }}>
                        <GroupOutlinedIcon sx={{ fontSize: 16 }} />
                    </Box>
                    <Box component="span" data-tip={'Same for everyone\nFills the empty boxes of a column. Goals that are set stay.'} tabIndex={0} sx={{ ...type.body, fontWeight: 500, borderRadius: '6px', cursor: 'help', ...focusRing }}>
                        Same for everyone
                    </Box>
                </Box>
                {metrics.map((metric, column) => (
                    <GoalBox
                        key={metric.key}
                        place={`0:${column}`}
                        metric={metric}
                        label={`${metric.label} of everyone without a goal`}
                        text={everyone[metric.key] ?? ''}
                        typed={everyone[metric.key] !== undefined}
                        placeholder={`${empty[column]} empty`}
                        disabled={empty[column] === 0 && !everyone[metric.key]}
                        onType={(text) => onType(null, metric.key, text)}
                    />
                ))}
            </Box>

            <Box role="rowgroup" sx={{ minHeight: listHeight(count) }}>
                {people.map((person, i) => (
                    <GoalRow
                        key={person.username}
                        row={i + 1}
                        person={person}
                        namesake={names.indexOf(person.name) !== names.lastIndexOf(person.name)}
                        metrics={metrics}
                        columns={columns}
                        typed={typed[person.username]}
                        fill={fill}
                        onType={onType}
                    />
                ))}
                {!people.length && <Box sx={{ ...type.label, color: dash.muted, py: '20px', textAlign: 'center', overflowWrap: 'anywhere' }}>{nobody}</Box>}
            </Box>

            <Box role="row" sx={{ ...rowSx, gridTemplateColumns: columns, position: { sm: 'sticky' }, bottom: 0, zIndex: 2, py: { xs: '12px', sm: 0 }, minHeight: { sm: 44 }, backgroundColor: dash.card, borderTop: `1px solid ${dash.lineStrong}` }}>
                <Box role="rowheader" sx={{ ...headSx, alignSelf: 'center', minHeight: 0, gap: '6px', ...type.label }}>
                    Together
                    <Box component="span" sx={{ color: dash.muted, ...tnum }} data-tip={plural(count, 'person', 'people')}>
                        {count}
                    </Box>
                </Box>
                {metrics.map((metric, column) => (
                    <Box key={metric.key} role="cell" sx={{ ...ellipsis, px: '11px', textAlign: 'right', ...type.body, fontWeight: 600 }}>
                        {totals[column] ? <Figure value={totals[column]} money={metric.money} exact /> : <Box sx={{ color: dash.muted, fontWeight: 400 }}>—</Box>}
                    </Box>
                ))}
            </Box>
        </Box>
    );
}

interface GoalRowProps {
    row: number;
    person: GoalPerson;
    /** Somebody else has the same name. */
    namesake: boolean;
    metrics: readonly GoalMetric[];
    columns: ReturnType<typeof columnsOf>;
    typed: TypedGoals | undefined;
    fill: Fill;
    onType: GoalsTableProps['onType'];
}

/** One person's goals. Typing for one person leaves the rows of the others alone. */
const GoalRow = memo(function GoalRow({ row, person, namesake, metrics, columns, typed, fill, onType }: GoalRowProps) {
    return (
        <Box role="row" sx={{ ...rowSx, gridTemplateColumns: columns, py: { xs: '10px', sm: '6px' }, '& + &': { borderTop: `1px solid ${dash.line}` } }}>
            <Box role="rowheader" sx={headSx}>
                <UserAvatar name={person.name} photoUrl={person.photoUrl} size={26} />
                <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                    <Box sx={{ ...type.body, lineHeight: 1.25 }}>{person.name}</Box>
                    {namesake && <Box sx={type.small}>{person.username}</Box>}
                </Box>
            </Box>
            {metrics.map((metric, column) => {
                const saved = person.targets[column] ?? null;
                const own = typed?.[metric.key];
                return (
                    <GoalBox
                        key={metric.key}
                        place={`${row}:${column}`}
                        metric={metric}
                        label={`${metric.label} of ${person.name}`}
                        text={boxText(saved, own, fill[metric.key])}
                        typed={own !== undefined}
                        saved={saved}
                        placeholder="—"
                        onType={(text) => onType(person.username, metric.key, text)}
                    />
                );
            })}
        </Box>
    );
});

interface GoalBoxProps {
    /** Its row and column, `3:0`. */
    place: string;
    metric: GoalMetric;
    label: string;
    text: string;
    /** The text is the user's own, not the saved goal or what everyone gets. */
    typed: boolean;
    /** The goal that stands now; left out for a box that has none of its own. */
    saved?: number | null;
    placeholder: string;
    disabled?: boolean;
    onType: (text: string | undefined) => void;
}

/** One goal. It reads `12,50,000`, and turns into plain digits while it is typed in. A changed one is tinted and says what it was. */
function GoalBox({ place, metric, label, text, typed, saved, placeholder, disabled, onType }: GoalBoxProps) {
    const { money } = metric;
    const id = useId();
    const input = useRef<HTMLInputElement>(null);
    const pressed = useRef(false);
    const [editing, setEditing] = useState(false);
    const goal = readGoal(text, money);
    const problem = !editing && goal === undefined ? goalProblem(text, money) : null;
    const changed = saved !== undefined && goal !== undefined && goal !== saved;

    // Typing replaces what is there, as in a spreadsheet: selected once the box shows its plain digits.
    useLayoutEffect(() => {
        if (editing) input.current?.select();
    }, [editing]);

    let was: ReactNode = undefined;
    if (changed) was = saved === null ? 'No goal until now' : `Was ${exactFigure(saved, money)}`;
    return (
        <Box role="cell" sx={{ minWidth: 0, alignSelf: 'start' }}>
            <Box aria-hidden sx={{ display: { xs: 'block', sm: 'none' }, mb: '3px', ...type.small, fontSize: '0.6875rem', ...ellipsis }}>
                {metric.label}
            </Box>
            <Box data-tip={was} sx={{ position: 'relative' }}>
                {money && (text || editing) && (
                    <Box component="span" aria-hidden sx={{ position: 'absolute', zIndex: 1, left: '10px', top: 0, bottom: 0, display: 'grid', placeItems: 'center', fontSize: '0.75rem', color: dash.muted, pointerEvents: 'none' }}>
                        ₹
                    </Box>
                )}
                <Box
                    component="input"
                    ref={input}
                    type="text"
                    inputMode={money ? 'decimal' : 'numeric'}
                    enterKeyHint="next"
                    autoComplete="off"
                    data-box={place}
                    data-numeric
                    aria-label={label}
                    aria-invalid={problem ? true : undefined}
                    aria-describedby={problem ? id : undefined}
                    disabled={disabled}
                    placeholder={placeholder}
                    value={editing || goal === undefined ? text : groupedGoal(goal)}
                    onChange={(event) => onType(event.target.value)}
                    onPointerDown={(event) => {
                        pressed.current = document.activeElement !== event.currentTarget;
                    }}
                    onFocus={(event) => {
                        const box = event.currentTarget;
                        setEditing(true);
                        // The press that brought the focus puts the cursor into the text afterwards.
                        if (pressed.current) requestAnimationFrame(() => box.select());
                        pressed.current = false;
                    }}
                    onBlur={() => setEditing(false)}
                    onKeyDown={(event) => {
                        if (event.key !== 'Escape' || !typed) return;
                        event.stopPropagation();
                        const box = event.currentTarget;
                        onType(undefined);
                        requestAnimationFrame(() => box.select());
                    }}
                    sx={{
                        appearance: 'none',
                        display: 'block',
                        width: '100%',
                        height: 36,
                        m: 0,
                        pl: money ? '24px' : '8px',
                        pr: '10px',
                        font: 'inherit',
                        ...type.body,
                        fontWeight: changed ? 600 : 400,
                        borderRadius: '8px',
                        border: `1px solid ${problem ? dash.bad : changed ? tint(dash.accent, 55) : dash.line}`,
                        backgroundColor: changed ? tint(dash.accent, 9) : dash.card,
                        // Clear of the names above and the totals below when the focus moves there.
                        scrollMargin: '56px',
                        outline: 'none',
                        transition: `border-color ${HOVER}, background-color ${HOVER}`,
                        '&::placeholder': { color: dash.muted, fontSize: '0.8125rem', opacity: 1 },
                        '&:focus::placeholder': { opacity: 0 },
                        '&:hover:not(:disabled)': { borderColor: dash.accent },
                        '&:focus': { borderColor: dash.accent, boxShadow: `0 0 0 3px ${tint(dash.accent, 22)}` },
                        '&:disabled': { backgroundColor: 'transparent', borderColor: 'transparent' },
                        '@media (pointer: coarse)': { height: 40 },
                        ...stillSx,
                    }}
                />
            </Box>
            {problem && (
                <Box id={id} sx={{ ...type.small, mt: '3px', textAlign: 'right', color: dash.badText }}>
                    {problem}
                </Box>
            )}
        </Box>
    );
}

/** The table before its people are known. */
export const GoalsGhost = () => (
    <Box aria-busy aria-label="Loading" sx={{ pt: '8px' }}>
        {[62, 44, 70, 52, 58, 40].map((width, i) => (
            <Box key={i} sx={{ ...rowSx, gridTemplateColumns: { xs: 'minmax(0, 1.7fr) minmax(0, 1fr)', sm: 'minmax(150px, 1.7fr) minmax(0, 1.45fr) minmax(0, 1fr) minmax(0, 1fr)' }, height: 49 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <Ghost sx={{ width: 26, height: 26, borderRadius: '50%', flexShrink: 0 }} />
                    <Ghost sx={{ width: `${width}%`, height: 12 }} />
                </Box>
                <Ghost sx={{ height: 36 }} />
                <Ghost sx={{ height: 36, display: { xs: 'none', sm: 'block' } }} />
                <Ghost sx={{ height: 36, display: { xs: 'none', sm: 'block' } }} />
            </Box>
        ))}
    </Box>
);
