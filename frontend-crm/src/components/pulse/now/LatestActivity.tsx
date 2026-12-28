import { Box } from '@mui/material';
import { dash, ellipsis, tnum, type } from '@/components/dashboards/kit/dash';
import type { PulseEvent, PulsePerson } from '@/types/pulseScreens.types';
import { clockOf } from '../kit/time';
import { RecordName } from '../kit/RecordName';

/** The last things people did, each with who and when. */
export function LatestActivity({ events }: { events: readonly (PulseEvent & { person: PulsePerson })[] }) {
    if (!events.length) return <Box sx={{ ...type.label, color: dash.muted, p: '14px 16px 16px' }}>Nothing has been changed today yet.</Box>;
    return (
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
            {events.map(({ id, at, action, summary, record, person }) => (
                <Box component="li" key={id} sx={{ px: '16px', py: '7px', '& + &': { borderTop: `1px solid ${dash.line}` } }}>
                    <Box sx={{ display: 'flex', gap: '8px', fontSize: '0.8125rem' }}>
                        <Box component="span" sx={{ flex: 1, fontWeight: 600, color: dash.ink, ...ellipsis }}>
                            {person.name}
                        </Box>
                        <Box component="time" dateTime={at} sx={{ fontSize: '0.75rem', color: dash.ink2, whiteSpace: 'nowrap', ...tnum }}>
                            {clockOf(at)}
                        </Box>
                    </Box>
                    <Box data-tip={summary ?? undefined} sx={{ display: 'flex', gap: '4px', fontSize: '0.79rem', color: dash.ink2, minWidth: 0 }}>
                        <Box component="span" sx={{ flexShrink: 0 }}>
                            {action}
                        </Box>
                        <RecordName record={record} />
                    </Box>
                </Box>
            ))}
        </Box>
    );
}
