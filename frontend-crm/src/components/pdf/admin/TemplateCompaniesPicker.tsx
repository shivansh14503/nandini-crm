'use client';

import React, { useMemo } from 'react';
import { Autocomplete, Box, Chip, TextField, Tooltip } from '@mui/material';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import { useCompanies, useSetQuotationTemplateCompanies } from '@/hooks/queries/useCompanySettings';
import type { Company } from '@/types/companySettings.types';
import type { PdfTemplateListItem } from '@/types/pdfTemplate.types';

export interface TemplateCompaniesPickerProps {
    template: PdfTemplateListItem;
    onSaved: (message: string) => void;
    onError: (err: unknown) => void;
}

/**
 * Admin › PDF Templates › Companies column (Jira CRM-358, many to many since CRM-359): the issuing companies whose
 * quotations print with this template. A template can serve several companies and a company can use several
 * templates; a company with none linked can print with any active template. Saved on each change.
 */
export function TemplateCompaniesPicker({ template, onSaved, onError }: TemplateCompaniesPickerProps) {
    const companies = useCompanies();
    const save = useSetQuotationTemplateCompanies();

    const all = useMemo(() => companies.data ?? [], [companies.data]);
    const picked = useMemo(() => all.filter((c) => c.quotationPdfTemplateIds.includes(template.id)), [all, template.id]);
    // Inactive branches can't issue new quotations: offered only while already picked.
    const options = useMemo(() => all.filter((c) => c.isActive || c.quotationPdfTemplateIds.includes(template.id)), [all, template.id]);

    const change = async (next: Company[]) => {
        try {
            await save.mutateAsync({ templateId: template.id, companyIds: next.map((c) => c.id) });
            onSaved('Companies updated');
        } catch (err) {
            onError(err);
        }
    };

    const disabled = !template.isActive && picked.length === 0;
    const field = (
        <Autocomplete<Company, true, false, false>
            multiple
            size="small"
            disableCloseOnSelect
            limitTags={2}
            options={options}
            value={picked}
            loading={companies.isLoading}
            disabled={disabled || save.isPending}
            onChange={(_, next) => void change(next)}
            getOptionLabel={(c) => c.companyName}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            renderValue={(value, getItemProps) =>
                value.map((c, index) => {
                    const { key, ...itemProps } = getItemProps({ index });
                    return <Chip key={key} size="small" label={c.companyName} {...itemProps} sx={{ maxWidth: 160, fontSize: '0.72rem' }} />;
                })
            }
            renderInput={(params) => <TextField {...params} placeholder={picked.length ? undefined : 'No companies'} sx={inputSx} />}
            sx={{ minWidth: 0, width: '100%' }}
        />
    );

    return (
        // The row opens the preview on click; the picker keeps its own clicks.
        <Box onClick={(e) => e.stopPropagation()} sx={{ minWidth: 0, width: '100%' }}>
            {disabled ? (
                <Tooltip title="Activate the template to pick companies for it">
                    <span>{field}</span>
                </Tooltip>
            ) : (
                field
            )}
        </Box>
    );
}
