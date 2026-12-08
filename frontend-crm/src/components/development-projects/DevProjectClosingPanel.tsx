'use client';

import React from 'react';
import { Box, Typography } from '@mui/material';

import { ClampedText } from '@/components/common/ClampedText';
import { FileLinkList } from '@/components/forms/rhf/RhfFileList';
import { CLOSING_FILE_FIELDS, type DevelopmentProject } from '@/types/developmentProject.types';
import { fmtDayOrRaw } from '@/utils/formats';

const labelSx = { fontSize: '0.7rem', fontWeight: 700, color: 'var(--mui-palette-text-secondary)', letterSpacing: '0.04em', textTransform: 'uppercase' } as const;
const valueSx = { fontSize: '0.88rem', fontWeight: 600, color: 'var(--crm-slate-900)', mt: 0.3, overflowWrap: 'anywhere' } as const;
const textSx = { fontSize: '0.88rem', color: 'var(--crm-slate-900)', mt: 0.3 } as const;

function Item({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography sx={labelSx}>{label}</Typography>
            {children}
        </Box>
    );
}

/** Whether the project shows its closing: only while it is closed (a reopened project's old closing is history). */
export const showsClosing = (project: DevelopmentProject) => project.status === 'Project Closed' && Boolean(project.closureDate);

/** What Close Project saved: Closure Date, Final Developed Customization List, Final Remarks and the final files. */
export function DevProjectClosingPanel({ project }: { project: DevelopmentProject }) {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Item label="Closure Date">
                <Typography sx={valueSx}>{fmtDayOrRaw(project.closureDate)}</Typography>
            </Item>
            <Item label="Final Developed Customization List">
                <ClampedText sx={textSx}>{project.finalCustomizationList}</ClampedText>
            </Item>
            <Item label="Final Remarks">
                <ClampedText sx={textSx}>{project.finalRemarks}</ClampedText>
            </Item>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(3, minmax(0, 1fr))' }, gap: 2 }}>
                {CLOSING_FILE_FIELDS.map(({ key, label }) => (
                    <Item key={key} label={label}>
                        <Box sx={{ mt: 0.4 }}>{project[key].length ? <FileLinkList files={project[key]} /> : <Typography sx={valueSx}>-</Typography>}</Box>
                    </Item>
                ))}
            </Box>
        </Box>
    );
}
