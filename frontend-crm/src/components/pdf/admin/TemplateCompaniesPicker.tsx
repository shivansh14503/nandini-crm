'use client';

import React, { useMemo } from 'react';
import { Autocomplete, Box, Chip, TextField, Tooltip, Typography } from '@mui/material';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import { useCompanies, useSetQuotationTemplateCompanies } from '@/hooks/queries/useCompanySettings';
import type { Company } from '@/types/companySettings.types';
import type { PdfTemplateListItem } from '@/types/pdfTemplate.types';

export interface TemplateCompaniesPickerProps {
    template: PdfTemplateListItem;
    /** Every template in the list, to name the one a company uses now. */
    templates: readonly PdfTemplateListItem[];
    onSaved: (message: string) => void;
    onError: (err: unknown) => void;
}

/**
 * Admin › PDF Templates › Companies column (Jira CRM-358): the issuing companies whose quotations print with this
 * template unless the user picks another. A company uses one template, so picking it here moves it off its previous
 * one; companies not picked anywhere print with the default template. Saved on each change.
 */
export function TemplateCompaniesPicker({ template, templates, onSaved, onError }: TemplateCompaniesPickerProps) {
    const companies = useCompanies();
    const save = useSetQuotationTemplateCompanies();

    const all = useMemo(() => companies.data ?? [], [companies.data]);
    const picked = useMemo(() => all.filter((c) => c.quotationPdfTemplateId === template.id), [all, template.id]);
    // Inactive branches can't issue new quotations: offered only while already picked.
    const options = useMemo(() => all.filter((c) => c.isActive || c.quotationPdfTemplateId === template.id), [all, template.id]);
    const templateName = (id: string | null) => (id ? templates.find((t) => t.id === id)?.name : undefined);

    const change = async (next: Company[]) => {
        const moved = next.filter((c) => c.quotationPdfTemplateId && c.quotationPdfTemplateId !== template.id);
        try {
            await save.mutateAsync({ templateId: template.id, companyIds: next.map((c) => c.id) });
            const from = moved.map((c) => templateName(c.quotationPdfTemplateId)).filter(Boolean);
            onSaved(from.length ? `Companies updated (moved from "${[...new Set(from)].join('", "')}")` : 'Companies updated');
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
            renderOption={(props, c) => {
                const { key, ...rest } = props as React.HTMLAttributes<HTMLLIElement> & { key: string };
                const other = c.quotationPdfTemplateId !== template.id ? templateName(c.quotationPdfTemplateId) : undefined;
                return (
                    <li key={key} {...rest}>
                        <Box sx={{ minWidth: 0 }}>
                            <Typography sx={{ fontSize: '0.82rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{c.companyName}</Typography>
                            {other && <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>Uses {other} now</Typography>}
                        </Box>
                    </li>
                );
            }}
            renderValue={(value, getItemProps) =>
                value.map((c, index) => {
                    const { key, ...itemProps } = getItemProps({ index });
                    return <Chip key={key} size="small" label={c.companyName} {...itemProps} sx={{ maxWidth: 160, fontSize: '0.72rem' }} />;
                })
            }
            renderInput={(params) => <TextField {...params} placeholder={picked.length ? undefined : 'Default for none'} sx={inputSx} />}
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
