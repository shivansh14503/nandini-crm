import { Box } from '@mui/material';
import { CARD_PAD } from '../../kit/Card';
import { dash, surface } from '../../kit/dash';
import { TileRow } from '../../kit/Layout';
import { Ghost, GhostCard } from '../../kit/States';

/** The Team screen while it is read for the first time: its tiles, and its people as rows or, on a phone, as blocks. */
export const TeamGhost = () => (
    <>
        <TileRow count={4} label="Loading">
            {[0, 1, 2, 3].map((i) => (
                <GhostCard key={i} height={{ xs: 148, md: 152 }} />
            ))}
        </TileRow>
        <Box aria-hidden sx={{ ...surface, px: CARD_PAD, pt: '14px', pb: '46px' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 34, mb: { xs: '10px', md: '42px' } }}>
                <Ghost sx={{ width: 90, height: 14 }} />
                <Ghost sx={{ width: { xs: 110, md: 320 }, height: 32 }} />
            </Box>
            {Array.from({ length: 10 }, (_, i) => (
                <Box
                    key={i}
                    sx={{
                        display: 'flex',
                        flexDirection: { xs: 'column', md: 'row' },
                        alignItems: { md: 'center' },
                        justifyContent: 'center',
                        gap: { xs: '16px', md: '24px' },
                        height: { xs: 184, md: 52 },
                        borderTop: `1px solid ${dash.line}`,
                    }}
                >
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px', width: { md: '28%' } }}>
                        <Ghost sx={{ display: { xs: 'none', md: 'block' }, width: 28, height: 28, borderRadius: '50%', flexShrink: 0 }} />
                        <Ghost sx={{ width: 92 + ((i * 37) % 50), height: 14 }} />
                    </Box>
                    <Ghost sx={{ height: 14, flex: { md: 1 } }} />
                    <Ghost sx={{ height: { xs: 36, md: 28 }, width: { md: 214 } }} />
                    <Ghost sx={{ display: { xs: 'none', md: 'block' }, height: 14, width: 200 }} />
                </Box>
            ))}
        </Box>
    </>
);
