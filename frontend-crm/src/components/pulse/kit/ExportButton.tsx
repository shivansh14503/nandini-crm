import type { MouseEvent } from 'react';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import { Box } from '@mui/material';
import { pillSx } from '@/components/dashboards/filters/pill';
import { dash, focusRing } from '@/components/dashboards/kit/dash';

export interface ExportButtonProps {
    busy: boolean;
    onClick: (event: MouseEvent<HTMLElement>) => void;
    /** It opens a menu, which is open or not. */
    menu?: { open: boolean };
}

/** Makes an Excel file of what a screen shows. */
export const ExportButton = ({ busy, onClick, menu }: ExportButtonProps) => (
    <Box
        component="button"
        type="button"
        {...(menu ? { 'aria-haspopup': 'menu', 'aria-expanded': menu.open } : {})}
        disabled={busy}
        onClick={onClick}
        sx={{ appearance: 'none', font: 'inherit', cursor: 'pointer', ...pillSx, display: 'inline-flex', alignItems: 'center', gap: '7px', px: '12px', flexShrink: 0, whiteSpace: 'nowrap', '&:disabled': { opacity: 0.6, cursor: 'default' }, ...focusRing }}
    >
        <FileDownloadOutlinedIcon aria-hidden sx={{ fontSize: 18, color: dash.muted }} />
        {busy ? 'Exporting…' : 'Export'}
    </Box>
);
