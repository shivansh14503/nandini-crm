'use client';

import { useState } from 'react';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import { Box, Menu, MenuItem } from '@mui/material';
import { pillSx } from '@/components/dashboards/filters/pill';
import { dash, focusRing } from '@/components/dashboards/kit/dash';

const CHOICES = [
    { rows: 'people', label: 'A row for each person' },
    { rows: 'days', label: 'A row for each person and day' },
] as const;

/** The numbers of the Team tab as an Excel file. */
export function ExportPill({ busy, onExport }: { busy: boolean; onExport: (rows: 'people' | 'days') => void }) {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    return (
        <>
            <Box
                component="button"
                type="button"
                aria-haspopup="menu"
                aria-expanded={Boolean(anchor)}
                disabled={busy}
                onClick={(event) => setAnchor(event.currentTarget)}
                sx={{ appearance: 'none', font: 'inherit', cursor: 'pointer', ...pillSx, display: 'inline-flex', alignItems: 'center', gap: '7px', px: '12px', flexShrink: 0, whiteSpace: 'nowrap', '&:disabled': { opacity: 0.6, cursor: 'default' }, ...focusRing }}
            >
                <FileDownloadOutlinedIcon aria-hidden sx={{ fontSize: 18, color: dash.muted }} />
                {busy ? 'Exporting…' : 'Export'}
            </Box>
            <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }} slotProps={{ paper: { sx: { mt: '6px', borderRadius: '12px', boxShadow: dash.shadowPop } } }}>
                {CHOICES.map(({ rows, label }) => (
                    <MenuItem
                        key={rows}
                        onClick={() => {
                            setAnchor(null);
                            onExport(rows);
                        }}
                        sx={{ fontSize: '0.8125rem', minHeight: 36 }}
                    >
                        {label}
                    </MenuItem>
                ))}
            </Menu>
        </>
    );
}
