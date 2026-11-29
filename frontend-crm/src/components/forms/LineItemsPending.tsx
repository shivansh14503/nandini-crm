'use client';

import React from 'react';
import { Box, Button, Typography } from '@mui/material';
import { FormFieldsSkeleton } from '../common/skeletons';
import type { RecordFormLoad } from './rhf/useRecordFormSync';

/**
 * Stands in for an opportunity / quotation form's Line items (and their totals) while the form shows the record's
 * lean list row (CRM-157 / CRM-159: list rows carry no line items): skeleton rows while the record loads, or an error
 * with Try again once its load has failed. Lines that aren't known yet are never shown as "no lines".
 */
export function LineItemsPending({ load }: { load: Pick<RecordFormLoad, 'failed' | 'retry'> }) {
    if (!load.failed) {
        return (
            <Box role="status" aria-label="Loading line items" sx={{ p: { xs: 1.5, md: 2.5 } }}>
                <FormFieldsSkeleton fields={6} columns={3} />
            </Box>
        );
    }
    return (
        <Box sx={{ p: { xs: 1.5, md: 2.5 } }}>
            <Box
                role="alert"
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 1,
                    p: 1.5,
                    borderRadius: '8px',
                    border: '1px solid var(--mui-palette-error-softBorder)',
                    backgroundColor: 'var(--mui-palette-error-soft)',
                }}
            >
                <Typography sx={{ flex: '1 1 180px', minWidth: 0, fontSize: '0.82rem', color: 'var(--mui-palette-error-main)' }}>
                    Couldn&apos;t load the line items. Saving is off until they load.
                </Typography>
                <Button
                    size="small"
                    onClick={load.retry}
                    sx={{
                        minHeight: 32,
                        textTransform: 'none',
                        fontSize: '0.78rem',
                        fontWeight: 600,
                        border: '1px solid var(--mui-palette-border-main)',
                        color: 'var(--crm-slate-700)',
                        backgroundColor: 'var(--mui-palette-background-paper)',
                        transition: 'all 0.15s ease',
                        '&:hover': {
                            borderColor: 'var(--crm-blue-300)',
                            backgroundColor: 'var(--mui-palette-primary-soft)',
                            color: 'var(--crm-text-blue-700)',
                        },
                    }}
                >
                    Try again
                </Button>
            </Box>
        </Box>
    );
}
