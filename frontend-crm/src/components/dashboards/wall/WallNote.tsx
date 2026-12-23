'use client';

import type { ReactNode } from 'react';
import type { SvgIconComponent } from '@mui/icons-material';
import { Box, ButtonBase } from '@mui/material';
import { dash, focusRing, HOVER, tint } from '../kit/dash';
import { wallText } from './wallLook';
import { useWallSize } from './wallSize';

/** In place of the numbers: there are none yet, or they can't be read. */
export function WallNote({ Icon, title, children }: { Icon: SvgIconComponent; title: string; children?: ReactNode }) {
    const { zoom } = useWallSize();
    return (
        <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '28px', textAlign: 'center', p: '40px', pb: '120px' }} style={{ zoom }}>
            <Box aria-hidden sx={{ width: 104, height: 104, borderRadius: '30px', display: 'grid', placeItems: 'center', color: dash.muted, backgroundColor: dash.track }}>
                <Icon sx={{ fontSize: 52 }} />
            </Box>
            <Box sx={{ ...wallText.name, fontWeight: 500, color: dash.ink2, maxWidth: 900 }}>{title}</Box>
            {children}
        </Box>
    );
}

export const NoteButton = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
    <ButtonBase onClick={onClick} sx={{ minHeight: 64, px: '32px', borderRadius: '18px', fontSize: 28, fontWeight: 600, color: dash.accentText, backgroundColor: tint(dash.accent, 11), transition: `background-color ${HOVER}`, '&:hover': { backgroundColor: tint(dash.accent, 18) }, ...focusRing }}>
        {children}
    </ButtonBase>
);
