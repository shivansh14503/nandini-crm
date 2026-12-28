import { Box } from '@mui/material';
import { dash } from '@/components/dashboards/kit/dash';
import type { PulseUsage } from '@/types/pulseScreens.types';
import { ModuleDot } from '../kit/Bars';
import { WarnChip } from '../kit/marks';
import { PickBars, type PickBarsProps } from '../kit/PickBars';
import { placeName } from '../places';

export interface ModuleUseProps extends Omit<PickBarsProps, 'rows'> {
    modules: NonNullable<PulseUsage['modules']>;
}

/** How many of the people who can open a module did, the least used first; a press narrows the list to those who didn't. */
export const ModuleUse = ({ modules, ...pick }: ModuleUseProps) => (
    <PickBars
        {...pick}
        rows={modules.map(({ module, people, of }) => ({
            key: module,
            mark: <ModuleDot module={module} />,
            label: placeName(module),
            share: people / of,
            disabled: people === of,
            tip: people === of ? 'Everybody who can open it did' : `Show the ${of - people} who can open it and didn’t`,
            figure:
                people === 0 ? (
                    <WarnChip>Nobody</WarnChip>
                ) : (
                    <Box component="span" sx={{ whiteSpace: 'nowrap', color: dash.ink2 }}>
                        <Box component="span" sx={{ fontWeight: 600, color: dash.ink }}>
                            {people}
                        </Box>{' '}
                        of {of}
                    </Box>
                ),
        }))}
    />
);
