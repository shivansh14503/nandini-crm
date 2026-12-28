import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { dash, ellipsis, HOVER, MORPH, plainButton, pressedSx, stillSx, tint, tnum } from '@/components/dashboards/kit/dash';

export interface PickBar {
    key: string;
    /** Before the label: a dot, a face. */
    mark: ReactNode;
    label: string;
    figure: ReactNode;
    /** How long its bar is, 0 to 1. */
    share: number;
    tip: string;
    /** Nothing to narrow the list to. */
    disabled?: boolean;
}

export interface PickBarsProps {
    rows: readonly PickBar[];
    /** The pressed one. */
    value: string | null;
    onChange: (key: string | null) => void;
}

/** Rows with a slim bar each; a press narrows the list beside them, and a second one takes that back. */
export const PickBars = ({ rows, value, onChange }: PickBarsProps) => (
    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: '6px 8px 10px', display: 'flex', flexDirection: 'column', gap: '1px' }}>
        {rows.map(({ key, mark, label, figure, share, tip, disabled = false }) => {
            const on = key === value;
            return (
                <li key={key}>
                    <Box
                        component="button"
                        type="button"
                        aria-pressed={on}
                        disabled={disabled}
                        data-tip={tip}
                        onClick={() => onChange(on ? null : key)}
                        sx={{
                            ...plainButton,
                            position: 'relative',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '9px',
                            width: '100%',
                            minHeight: 36,
                            p: '2px 8px 6px',
                            borderRadius: '8px',
                            fontSize: '0.8125rem',
                            transition: `background-color ${HOVER}`,
                            ...tnum,
                            ...(on ? pressedSx() : { '&:hover:not(:disabled)': { backgroundColor: tint(dash.accent, 6) } }),
                            '&:disabled': { cursor: 'default' },
                            '@media (pointer: coarse)': { minHeight: 40 },
                            ...stillSx,
                        }}
                    >
                        {mark}
                        <Box component="span" sx={{ flex: 1, color: dash.ink2, ...ellipsis }}>
                            {label}
                        </Box>
                        {figure}
                        <Box aria-hidden component="span" sx={{ position: 'absolute', inset: 'auto 8px 2px', height: 3, borderRadius: '2px', backgroundColor: dash.track }}>
                            <Box component="span" data-ink sx={{ display: 'block', height: 3, borderRadius: '2px', backgroundColor: dash.accent, opacity: 0.8, transition: `width ${MORPH}`, ...stillSx }} style={{ width: `${100 * share}%` }} />
                        </Box>
                    </Box>
                </li>
            );
        })}
    </Box>
);
