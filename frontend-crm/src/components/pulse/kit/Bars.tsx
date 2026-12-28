import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { dash, ellipsis, MORPH, stillSx, tnum, type } from '@/components/dashboards/kit/dash';
import { shareText } from '@/components/dashboards/kit/numbers';
import { getModuleColor, moduleKeyFrom } from '@/theme/moduleColors';
import type { PulseShare } from '@/types/pulseScreens.types';
import { placeName } from '../places';

const dotColor = (module: string) => {
    const key = moduleKeyFrom(module === 'sub-opportunities' ? 'opportunities' : module);
    return key ? getModuleColor(key).main : dash.muted;
};

/** A module by its colour; grey for a part of the CRM that has none of its own. */
export const ModuleDot = ({ module }: { module: string }) => <Box component="span" aria-hidden data-ink sx={{ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, backgroundColor: dotColor(module) }} />;

export interface Bar {
    key: string;
    /** Before the label: a dot in the colour of its module, or something else. */
    module?: string;
    mark?: ReactNode;
    label: ReactNode;
    value: number;
}

export interface BarsProps {
    rows: readonly Bar[];
    text: (value: number) => string;
    /** What all of it is: each row then says its share, and its bar is that share. Left out, a bar is measured against the longest. */
    total?: number;
    empty: string;
}

/** Rows by their size, each with a slim bar. */
export function Bars({ rows, text, total, empty }: BarsProps) {
    if (!rows.length) return <Box sx={{ ...type.label, color: dash.muted, p: '14px 16px 16px' }}>{empty}</Box>;
    const whole = Math.max(1, total ?? Math.max(...rows.map((row) => row.value)));
    return (
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: '8px 16px 14px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
            {rows.map(({ key, module, mark, label, value }) => (
                <Box component="li" key={key} sx={{ position: 'relative', display: 'flex', alignItems: 'center', gap: '9px', minHeight: 30, pb: '4px', fontSize: '0.8125rem', ...tnum }}>
                    {mark ?? <ModuleDot module={module ?? ''} />}
                    <Box component="span" sx={{ flex: 1, color: dash.ink2, ...ellipsis }}>
                        {label}
                    </Box>
                    <Box component="span" sx={{ fontWeight: 600, color: dash.ink }}>
                        {text(value)}
                    </Box>
                    {total !== undefined && (
                        <Box component="span" data-tip="Share of all active time" sx={{ width: 36, textAlign: 'right', fontSize: '0.75rem', color: dash.muted }}>
                            {shareText(value, whole)}
                        </Box>
                    )}
                    <Box aria-hidden sx={{ position: 'absolute', inset: 'auto 0 0', height: 3, borderRadius: '2px', backgroundColor: dash.track }}>
                        <Box data-ink sx={{ height: 3, borderRadius: '2px', backgroundColor: dash.accent, opacity: 0.8, transition: `width ${MORPH}`, ...stillSx }} style={{ width: `${(100 * value) / whole}%` }} />
                    </Box>
                </Box>
            ))}
        </Box>
    );
}

/** The modules by how much they were used. */
export const ModuleBars = ({ rows, ...bars }: { rows: readonly PulseShare[] } & Omit<BarsProps, 'rows'>) => <Bars rows={rows.map(({ module, value }) => ({ key: module, module, label: placeName(module), value }))} {...bars} />;
