import Link from 'next/link';
import { Box, Button } from '@mui/material';
import { surface } from '@/components/dashboards/kit/dash';
import { EmptyNote } from '@/components/dashboards/kit/States';
import { primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import type { PulseMe } from '@/types/pulse.types';
import { PulseIcon } from './PulseIcon';

/** In place of a screen while nothing is recorded; who may turn it on gets the way there. */
export function PulseOff({ me }: { me: PulseMe }) {
    return (
        <Box sx={{ ...surface, display: 'flex', minHeight: 320 }}>
            <EmptyNote Icon={PulseIcon} title="Pulse is off. Once it is on, this shows who is using the CRM, and on what.">
                {me.sees === 'everyone' && (
                    <Button component={Link} href={ROUTES.PULSE_SETTINGS} variant="contained" sx={primaryButtonSx}>
                        Open settings
                    </Button>
                )}
            </EmptyNote>
        </Box>
    );
}
