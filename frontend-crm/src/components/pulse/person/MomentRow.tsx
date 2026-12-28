import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { dash, ellipsis, tnum } from '@/components/dashboards/kit/dash';
import type { PulseMoment } from '@/types/pulseScreens.types';
import { RecordName } from '../kit/RecordName';
import { clockOf, lengthText, secondsBetween } from '../kit/time';
import { placeName } from '../places';
import { didText, MOMENT_LOOK, recordOf } from './momentLook';

export interface MomentRowProps {
    moment: PulseMoment;
    /** More of it than its one line, in place of what it says about the change. */
    children?: ReactNode;
}

/** One thing somebody did, in a list: when, what, and the record it was about. */
export function MomentRow({ moment, children }: MomentRowProps) {
    const { kind, at, to, text } = moment;
    const record = recordOf(moment);
    const { Icon, is } = MOMENT_LOOK[kind];
    const did = didText(moment);
    const seconds = to ? secondsBetween(at, to) : 0;
    const more = [record && (is ?? (record.name ? placeName(record.module) : null)), seconds >= 60 ? lengthText(seconds) : seconds > 0 ? 'under a minute' : null, kind === 'export' || children ? null : text].filter(Boolean).join(' · ');
    return (
        <Box component="li" sx={{ display: 'flex', alignItems: children ? 'flex-start' : 'center', gap: '11px', px: '16px', py: '7px', borderTop: `1px solid ${dash.line}` }}>
            <Box component="time" dateTime={at} sx={{ width: 62, flexShrink: 0, fontSize: '0.75rem', color: dash.ink2, whiteSpace: 'nowrap', ...(children ? { lineHeight: '28px' } : {}), ...tnum }}>
                {clockOf(at)}
            </Box>
            <Box aria-hidden sx={{ width: 28, height: 28, borderRadius: '8px', display: 'grid', placeItems: 'center', flexShrink: 0, color: dash.ink2, backgroundColor: dash.soft }}>
                <Icon sx={{ fontSize: 16 }} />
            </Box>
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Box sx={{ display: 'flex', gap: '4px', fontSize: '0.84rem', color: dash.ink2, minWidth: 0 }}>
                    {did && (
                        <Box component="span" sx={{ flexShrink: 0 }}>
                            {did}
                        </Box>
                    )}
                    {record && <RecordName record={record} />}
                </Box>
                {more && (
                    <Box data-tip={more} sx={{ fontSize: '0.75rem', color: dash.ink2, ...ellipsis }}>
                        {more}
                    </Box>
                )}
                {children}
            </Box>
        </Box>
    );
}
