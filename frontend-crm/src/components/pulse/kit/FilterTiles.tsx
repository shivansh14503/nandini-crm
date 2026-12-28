import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { dash, focusRing, HOVER, plainButton, pressedSx, stillSx, tint, type, type Sx } from '@/components/dashboards/kit/dash';
import { fmtCount } from '@/utils/formats';

export interface FilterTile<Key extends string> {
    key: Key;
    label: string;
    /** The label on a small screen. */
    short: string;
    tip: string;
    mark: ReactNode;
    count: number;
    /** Wider than the others on a phone. */
    wide?: boolean;
}

export interface FilterTilesProps<Key extends string> {
    tiles: readonly FilterTile<Key>[];
    /** The pressed one. */
    value: Key | null;
    onChange: (key: Key | null) => void;
    sx?: Sx;
}

/** How many there are of each kind: a tile narrows the list under it to them, and a second press takes that back. */
export const FilterTiles = <Key extends string>({ tiles, value, onChange, sx }: FilterTilesProps<Key>) => (
    <Box sx={{ minWidth: 0, display: 'flex', ...sx }}>
        {tiles.map(({ key, label, short, tip, mark, count, wide = false }) => {
            const on = key === value;
            return (
                <Box key={key} sx={{ flex: { xs: wide ? 1.35 : 1, sm: 1 }, minWidth: 0, p: { xs: '2px', md: '6px' }, '&:not(:first-of-type)': { borderLeft: `1px solid ${dash.line}` } }}>
                    <Box
                        component="button"
                        type="button"
                        aria-pressed={on}
                        data-tip={`${tip}\n${on ? 'Press again to show all' : 'Press to show only these'}`}
                        onClick={() => onChange(on ? null : key)}
                        sx={{
                            ...plainButton,
                            display: 'block',
                            width: '100%',
                            p: { xs: '8px 5px', sm: '8px 10px', md: '8px 12px' },
                            borderRadius: '10px',
                            transition: `background-color ${HOVER}, box-shadow ${HOVER}`,
                            ...(on ? pressedSx() : { '&:hover': { backgroundColor: tint(dash.accent, 6) } }),
                            ...focusRing,
                            ...stillSx,
                        }}
                    >
                        <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: { xs: '4px', sm: '7px' }, minHeight: 22, ...type.label, fontSize: { xs: '0.72rem', sm: '0.8125rem' }, whiteSpace: 'nowrap' }}>
                            {mark}
                            <Box component="span" sx={{ display: { xs: 'none', md: 'inline' } }}>
                                {label}
                            </Box>
                            <Box component="span" sx={{ display: { md: 'none' } }}>
                                {short}
                            </Box>
                        </Box>
                        <Box component="span" sx={{ display: 'block', mt: '2px', ...type.value, fontSize: { xs: '1.375rem', sm: '1.75rem' } }}>
                            {fmtCount(count)}
                        </Box>
                    </Box>
                </Box>
            );
        })}
    </Box>
);
