'use client';

import { useMemo, useState } from 'react';
import FilterAltOutlinedIcon from '@mui/icons-material/FilterAltOutlined';
import { Box, Button } from '@mui/material';
import { ConditionSummary, ReportConditionsDialog, useReportConditionFields } from '@/components/reports/ReportConditions';
import type { ConditionBuilderField } from '@/components/settings/conditions/ConditionBuilder';
import { secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { validateConditions } from '@/lib/conditions/conditions';
import type { ReportConditions, ReportModule, ReportRelatedLink } from '@/types/report.types';
import { dash, type } from '../../kit/dash';
import { moduleName } from './definitions';

export interface ConditionsFieldProps {
    module: ReportModule;
    /** One of several modules the dashlet counts: it says which. */
    named?: boolean;
    conditions: ReportConditions;
    /** Related modules whose fields can be tested too. */
    related?: readonly ReportRelatedLink[];
    /** The definition's totals of related records, which can be tested too. */
    totals?: readonly ConditionBuilderField[];
    /** All the fields that can be tested are known. */
    settled?: boolean;
    onChange: (conditions: ReportConditions) => void;
}

/** Which records of a module count: the conditions in words, and the report builder's own dialog to change them. */
export function ConditionsField({ module, named = false, conditions, onChange, ...fields }: ConditionsFieldProps) {
    const [open, setOpen] = useState(false);
    const does = conditions ? 'Change conditions' : 'Add conditions';
    return (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '8px' }}>
            {!named && conditions && <Words {...{ module, conditions, onChange, open, ...fields }} onClose={() => setOpen(false)} />}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                {named && (
                    <Box component="span" sx={{ ...type.label, flex: 1, minWidth: 0, color: dash.ink }}>
                        {moduleName(module)}
                    </Box>
                )}
                <Button
                    size="small"
                    variant="outlined"
                    startIcon={<FilterAltOutlinedIcon sx={{ fontSize: '18px !important' }} />}
                    aria-haspopup="dialog"
                    aria-label={named ? `${does} for ${moduleName(module)}` : undefined}
                    onClick={() => setOpen(true)}
                    sx={{ ...secondaryButtonSx, minHeight: named ? 34 : 38, ...(named ? {} : { width: '100%' }), '@media (pointer: coarse)': { minHeight: 40 } }}
                >
                    {named ? (conditions ? 'Change' : 'Add') : does}
                </Button>
            </Box>
            {(named ? conditions || open : open && !conditions) && <Words {...{ module, conditions, onChange, open, ...fields }} onClose={() => setOpen(false)} />}
        </Box>
    );
}

interface WordsProps extends Omit<ConditionsFieldProps, 'named'> {
    open: boolean;
    onClose: () => void;
}

/** The fields a module's conditions can test take a while to put together: only where there are conditions, or some are being made. */
function Words({ module, conditions, related, totals, settled = true, open, onChange, onClose }: WordsProps) {
    const fields = useReportConditionFields(module, conditions, related, totals);
    const broken = useMemo(() => (conditions && settled && fields.length ? validateConditions(conditions, fields).length : 0), [conditions, settled, fields]);
    return (
        <>
            {conditions && (
                <Box sx={{ px: '12px', py: '10px', borderRadius: '10px', backgroundColor: dash.soft, minWidth: 0 }}>
                    <ConditionSummary group={conditions} fields={fields} />
                    {broken > 0 && (
                        <Box data-tip={'Its field left the form, or your role doesn’t show it\nNo record meets it'} sx={{ ...type.small, mt: '6px', fontWeight: 600, color: dash.warnText }}>
                            {broken === 1 ? 'One can’t be tested any more' : `${broken} can’t be tested any more`}
                        </Box>
                    )}
                </Box>
            )}
            {open && (
                <ReportConditionsDialog
                    value={conditions}
                    fields={fields}
                    recordsLabel={moduleName(module).toLowerCase()}
                    onApply={(next) => {
                        onChange(next);
                        onClose();
                    }}
                    onClose={onClose}
                />
            )}
        </>
    );
}
