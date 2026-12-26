'use client';

import { useState } from 'react';
import { Menu, MenuItem } from '@mui/material';
import { dash } from '@/components/dashboards/kit/dash';
import { ExportButton } from '../kit/ExportButton';

const CHOICES = [
    { rows: 'people', label: 'A row for each person' },
    { rows: 'days', label: 'A row for each person and day' },
] as const;

/** The numbers of the Team tab as an Excel file. */
export function ExportPill({ busy, onExport }: { busy: boolean; onExport: (rows: 'people' | 'days') => void }) {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    return (
        <>
            <ExportButton busy={busy} menu={{ open: Boolean(anchor) }} onClick={(event) => setAnchor(event.currentTarget)} />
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
