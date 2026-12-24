'use client';

import { Box } from '@mui/material';
import type { RecordRowDto, RowCellDto } from '@/types/dashboardScreens.types';
import type { ReportModule } from '@/types/report.types';
import { dash, ellipsis, srOnly, tnum, type, type Sx } from '../kit/dash';
import { Figure } from '../kit/Figure';
import { isNumeric, readCell } from '../saved/widgets/reportCells';

/** The fields somebody added to the rows of a list: columns of their own where there is room for them, else a line under the second one. */

export interface AddedColumn {
    id: string;
    label: string;
    /** Figures stand under each other, at the right. */
    numeric: boolean;
}

/** What a row holds, by the column it stands in. Where kinds mix, fields of one name share a column; a name that comes twice in one row is two of them. */
export function cellsOf({ cells = [] }: Pick<RecordRowDto, 'cells'>): ReadonlyMap<string, RowCellDto> {
    const seen = new Map<string, number>();
    return new Map(
        cells.map((cell) => {
            const nth = seen.get(cell.label) ?? 0;
            seen.set(cell.label, nth + 1);
            return [`${cell.label}:${nth}`, cell];
        }),
    );
}

export function columnsOf(rows: readonly Pick<RecordRowDto, 'cells'>[]): AddedColumn[] {
    const columns = new Map<string, AddedColumn>();
    for (const row of rows) for (const [id, { label, type: kind }] of cellsOf(row)) if (!columns.has(id)) columns.set(id, { id, label, numeric: isNumeric(kind) });
    return [...columns.values()];
}

/** From how wide a list on its added columns stand side by side: what the row needs without them, and each of them. Never on a list whose rows fold anyway. */
export const roomFor = (columns: number, amounts: boolean) => Math.max(600, 500 + (amounts ? 76 : 0) + 126 * columns);

/** A column takes what its longest value needs, up to a width, and keeps clear of the next one. */
const columnSx = (numeric: boolean): Sx => ({ ...ellipsis, boxSizing: 'content-box', maxWidth: 150, pr: '10px', textAlign: numeric ? 'right' : 'left' });

/** The name over a column. */
export const ColumnName = ({ column: { label, numeric }, sx }: { column: AddedColumn; sx: Sx }) => (
    <Box component="span" data-tip={label.length > 18 ? label : undefined} sx={{ ...type.small, fontWeight: 500, ...columnSx(numeric), ...sx }}>
        {label}
    </Box>
);

const DATED: ReadonlySet<string> = new Set(['date', 'datetime', 'time']);

export interface ColumnCellProps {
    /** What the row holds here; undefined = its kind has no such field. */
    cell: RowCellDto | undefined;
    row: RecordRowDto;
    today: string;
    onPress: () => void;
    sx: Sx;
}

/** A field in its column: a dash where nothing is entered, and nothing at all where the record can't have it. */
export function ColumnCell({ cell, row, today, onPress, sx }: ColumnCellProps) {
    if (!cell) return null;
    const { text, rupees, tip } = readCell(cell.text, cell, row.module as ReportModule, today);
    const numeric = isNumeric(cell.type);
    return (
        // Over the row for the sake of its tooltip, and it opens the record like every other part of it.
        <Box
            component="span"
            data-tip={tip}
            onClick={onPress}
            sx={{ position: 'relative', zIndex: 1, cursor: 'pointer', ...type.label, ...(numeric || DATED.has(cell.type) ? tnum : {}), ...columnSx(numeric), ...(text || rupees !== null ? {} : { color: dash.muted }), ...sx }}
        >
            <Box component="span" sx={srOnly}>
                {cell.label}:{' '}
            </Box>
            {rupees !== null ? <Figure value={rupees} money /> : text || '—'}
        </Box>
    );
}

/** As much of a value as the line holds. */
const CUT = 40;
/** The dot before a field: that of the first one in a line is out of sight. */
const DOT = '11px';

/** The same fields one after the other, each with its name; those without a value are left out: `Priority High · City Pune`. Lines break between two of them, not inside one. */
export function CellsInLine({ row, today, sx }: { row: RecordRowDto; today: string; sx: Sx }) {
    const filled = (row.cells ?? []).flatMap((cell) => {
        const { text, rupees } = readCell(cell.text, cell, row.module as ReportModule, today);
        return text || rupees !== null ? [{ label: cell.label, text, rupees }] : [];
    });
    if (!filled.length) return null;
    return (
        <Box component="span" sx={{ ...type.small, overflow: 'hidden', overflowWrap: 'anywhere', ...sx }}>
            <Box component="span" sx={{ display: 'flex', flexWrap: 'wrap', ml: `-${DOT}` }}>
                {filled.map(({ label, text, rupees }, i) => (
                    <Box key={i} component="span" sx={{ position: 'relative', maxWidth: '100%', pl: DOT, '&::before': { content: '"·"', position: 'absolute', left: '4px' } }}>
                        {label}{' '}
                        <Box component="span" sx={{ color: dash.ink2 }}>
                            {rupees !== null ? <Figure value={rupees} money /> : text.length > CUT ? `${text.slice(0, CUT - 1).trimEnd()}…` : text}
                        </Box>
                    </Box>
                ))}
            </Box>
        </Box>
    );
}
