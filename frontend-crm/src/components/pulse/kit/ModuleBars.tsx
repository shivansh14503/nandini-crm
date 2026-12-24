import { Box } from '@mui/material';
import { dash, ellipsis, MORPH, stillSx, tnum, type } from '@/components/dashboards/kit/dash';
import { getModuleColor, moduleKeyFrom } from '@/theme/moduleColors';
import type { PulseShare } from '@/types/pulseScreens.types';
import { placeName } from '../places';

const dotColor = (module: string) => {
    const key = moduleKeyFrom(module === 'sub-opportunities' ? 'opportunities' : module);
    return key ? getModuleColor(key).main : dash.muted;
};

/** The modules by how much they were used, each with a slim bar: against the most used, or, with `shares`, against all of them. */
export function ModuleBars({ rows, text, shares = false, empty }: { rows: readonly PulseShare[]; text: (value: number) => string; shares?: boolean; empty: string }) {
    if (!rows.length) return <Box sx={{ ...type.label, color: dash.muted, p: '14px 16px 16px' }}>{empty}</Box>;
    const total = rows.reduce((sum, row) => sum + row.value, 0);
    const whole = shares ? total : Math.max(...rows.map((row) => row.value));
    return (
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: '8px 16px 14px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
            {rows.map(({ module, value }) => (
                <Box component="li" key={module} sx={{ position: 'relative', display: 'flex', alignItems: 'center', gap: '9px', minHeight: 30, pb: '4px', fontSize: '0.8125rem', ...tnum }}>
                    <Box aria-hidden data-ink sx={{ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, backgroundColor: dotColor(module) }} />
                    <Box component="span" sx={{ flex: 1, color: dash.ink2, ...ellipsis }}>
                        {placeName(module)}
                    </Box>
                    <Box component="span" sx={{ fontWeight: 600, color: dash.ink }}>
                        {text(value)}
                    </Box>
                    {shares && (
                        <Box component="span" sx={{ width: 36, textAlign: 'right', fontSize: '0.75rem', color: dash.muted }}>
                            {Math.round((100 * value) / total)}%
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
