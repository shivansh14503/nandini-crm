import { Box } from '@mui/material';
import { dash, ellipsis, HOVER, MORPH, plainButton, pressedSx, stillSx, tint, tnum } from '@/components/dashboards/kit/dash';
import type { PulseUsage } from '@/types/pulseScreens.types';
import { moduleDot } from '../kit/Bars';
import { WarnChip } from '../kit/marks';
import { placeName } from '../places';

export interface ModuleUseProps {
    modules: NonNullable<PulseUsage['modules']>;
    /** The pressed one. */
    value: string | null;
    onChange: (module: string | null) => void;
}

/** How many of the people who can open a module did, the least used first; a press narrows the list to those who didn't. */
export const ModuleUse = ({ modules, value, onChange }: ModuleUseProps) => (
    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: '6px 8px 10px', display: 'flex', flexDirection: 'column', gap: '1px' }}>
        {modules.map(({ module, people, of }) => {
            const on = module === value;
            const everybody = people === of;
            return (
                <li key={module}>
                    <Box
                        component="button"
                        type="button"
                        aria-pressed={on}
                        disabled={everybody}
                        data-tip={everybody ? 'Everybody who can open it did' : `Show the ${of - people} who can open it and didn’t`}
                        onClick={() => onChange(on ? null : module)}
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
                        <Box aria-hidden data-ink component="span" sx={{ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, backgroundColor: moduleDot(module) }} />
                        <Box component="span" sx={{ flex: 1, color: dash.ink2, ...ellipsis }}>
                            {placeName(module)}
                        </Box>
                        {people === 0 ? (
                            <WarnChip>Nobody</WarnChip>
                        ) : (
                            <Box component="span" sx={{ whiteSpace: 'nowrap', color: dash.ink2 }}>
                                <Box component="span" sx={{ fontWeight: 600, color: dash.ink }}>
                                    {people}
                                </Box>{' '}
                                of {of}
                            </Box>
                        )}
                        <Box aria-hidden component="span" sx={{ position: 'absolute', inset: 'auto 8px 2px', height: 3, borderRadius: '2px', backgroundColor: dash.track }}>
                            <Box component="span" data-ink sx={{ display: 'block', height: 3, borderRadius: '2px', backgroundColor: dash.accent, opacity: 0.8, transition: `width ${MORPH}`, ...stillSx }} style={{ width: `${(100 * people) / of}%` }} />
                        </Box>
                    </Box>
                </li>
            );
        })}
    </Box>
);
