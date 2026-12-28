import type { MouseEvent, ReactNode } from 'react';
import type { SvgIconComponent } from '@mui/icons-material';
import { Box } from '@mui/material';
import { pillSx } from '@/components/dashboards/filters/pill';
import { dash, focusRing } from '@/components/dashboards/kit/dash';

export interface PillButtonProps {
    Icon: SvgIconComponent;
    children: ReactNode;
    tip?: string;
    disabled?: boolean;
    onClick: (event: MouseEvent<HTMLElement>) => void;
    /** It opens a menu, which is open or not. */
    menu?: { open: boolean };
}

/** A button in the header of a Pulse or Employee 360 screen, beside its filters. */
export const PillButton = ({ Icon, children, tip, disabled, onClick, menu }: PillButtonProps) => (
    <Box
        component="button"
        type="button"
        {...(menu ? { 'aria-haspopup': 'menu', 'aria-expanded': menu.open } : {})}
        disabled={disabled}
        onClick={onClick}
        data-tip={tip}
        sx={{ appearance: 'none', font: 'inherit', cursor: 'pointer', ...pillSx, display: 'inline-flex', alignItems: 'center', gap: '7px', px: '12px', flexShrink: 0, whiteSpace: 'nowrap', '&:disabled': { opacity: 0.6, cursor: 'default' }, ...focusRing }}
    >
        <Icon aria-hidden sx={{ fontSize: 18, color: dash.muted }} />
        {children}
    </Box>
);
