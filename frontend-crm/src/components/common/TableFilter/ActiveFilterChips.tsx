'use client';

import { Box, Button, Chip, Typography } from '@mui/material';
import FilterListIcon from '@mui/icons-material/FilterList';
import { describeCondition, isConditionComplete } from './applyFilter';
import { useResolveOptionLabels } from './asyncOptions';
import type { TableFilterController } from './useTableFilter';
import { fmtCount, useDisplayFormats } from '@/utils/formats';

/** The applied filter as removable chips above the table; clicking a chip reopens the dialog. */
export function ActiveFilterChips({ controller }: { controller: TableFilterController }) {
    useDisplayFormats();
    const { criteria, fields } = controller;
    // Server-searched options (e.g. products by id): their chips show names once the server answers.
    useResolveOptionLabels(fields.byKey, [criteria?.conditions]);
    if (!criteria) return null;
    const entries = Object.entries(criteria.conditions).filter(([key, c]) => isConditionComplete(fields.byKey.get(key), c));
    if (entries.length === 0) return null;

    return (
        <Box
            sx={{
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 0.75,
                px: 1.5,
                py: 1,
                borderBottom: '1px solid var(--mui-palette-border-light)',
                backgroundColor: 'var(--mui-palette-background-subtle)',
            }}
        >
            <FilterListIcon sx={{ fontSize: 16, color: 'var(--crm-text-blue-600)' }} />
            <Typography sx={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--crm-text-blue-800)', mr: 0.5 }}>
                {controller.matchCount === null ? 'Filtered by' : `${fmtCount(controller.matchCount)} match`}
            </Typography>
            {entries.map(([key, c]) => {
                const field = fields.byKey.get(key)!;
                return (
                    <Chip
                        key={key}
                        size="small"
                        label={describeCondition(field, c)}
                        onClick={controller.open}
                        onDelete={() => controller.removeCondition(key)}
                        sx={{
                            height: 24,
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            backgroundColor: 'var(--mui-palette-background-paper)',
                            border: '1px solid var(--mui-palette-primary-softBorder)',
                            color: 'var(--crm-text-blue-800)',
                            maxWidth: 360,
                        }}
                    />
                );
            })}
            <Button size="small" onClick={controller.clear} sx={{ textTransform: 'none', fontWeight: 700, fontSize: '0.75rem', minWidth: 0, px: 1 }}>
                Clear all
            </Button>
        </Box>
    );
}
