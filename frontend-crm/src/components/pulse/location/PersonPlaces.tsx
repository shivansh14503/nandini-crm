'use client';

import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { Box } from '@mui/material';
import { dash, focusRing, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import type { LocationPlace } from '@/types/pulseLocation.types';
import { clockOf } from '../kit/time';
import { accuracyText, mapsHref } from './locationText';

/** One person's places on a day, the newest first. */
export function PersonPlaces({ places }: { places: readonly LocationPlace[] }) {
    if (places.length === 0) return <Box sx={{ ...type.label, color: dash.muted, p: '22px 16px', textAlign: 'center' }}>No location was recorded on this day.</Box>;
    return (
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
            {places.toReversed().map((place) => (
                <Box component="li" key={place.at} sx={rowSx}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Box component="time" dateTime={place.at} sx={{ ...type.body, fontSize: '0.8125rem', fontWeight: 600, ...tnum }}>
                            {clockOf(place.at)}
                        </Box>
                        <Box sx={{ ...type.small, color: dash.ink2 }}>
                            {accuracyText(place.accuracy)}
                            {place.asked && ', pinged'}
                        </Box>
                    </Box>
                    <Box component="a" href={mapsHref(place)} target="_blank" rel="noopener noreferrer" aria-label={`Open the place of ${clockOf(place.at)} in Google Maps`} sx={linkSx}>
                        Google Maps
                        <OpenInNewIcon aria-hidden sx={{ fontSize: 13 }} />
                    </Box>
                </Box>
            ))}
        </Box>
    );
}

const rowSx: Sx = { display: 'flex', alignItems: 'center', gap: '10px', px: '16px', py: '8px', '& + &': { borderTop: `1px solid ${dash.line}` } };
const linkSx: Sx = { display: 'inline-flex', alignItems: 'center', gap: '4px', minHeight: 32, borderRadius: '6px', fontSize: '0.75rem', fontWeight: 600, color: 'var(--crm-text-blue-700)', textDecoration: 'none', '&:hover': { textDecoration: 'underline' }, '@media (pointer: coarse)': { minHeight: 40 }, ...focusRing };
