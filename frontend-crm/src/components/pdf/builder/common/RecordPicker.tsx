'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Autocomplete, Box, TextField, Typography } from '@mui/material';
import { quotationService } from '@/services/quotation.service';
import { contractService } from '@/services/contract.service';
import { queryKeys } from '@/hooks/queries/queryKeys';
import type { PaginationParams } from '@/types/api.types';
import type { PdfModule } from '@/types/pdfTemplate.types';
import type { SeriesModule } from '@/types/documentSeries.types';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';

export interface PickedRecord {
    id: string;
    label: string;
}

/** One search result: the record's number (printed only where its series shows numbers), name and a second line. */
interface FoundRecord {
    id: string;
    number: string;
    name: string;
    other: string;
}

interface PickerOption extends PickedRecord {
    title: string;
    subtitle: string;
}

/** Where each module's records are searched (code / title / customer on the server), 10 at a time. */
const SOURCES: Record<PdfModule, { plural: string; series: SeriesModule; queryKey: (params: PaginationParams) => readonly unknown[]; search: (params: PaginationParams) => Promise<FoundRecord[]> }> = {
    QUOTATION: {
        plural: 'quotations',
        series: 'quotation',
        queryKey: (params) => queryKeys.quotations.list({ ...params, picker: 'pdf' }),
        search: async (params) => (await quotationService.list(params)).data.map((q) => ({ id: q.id, number: q.quotationCode, name: q.organizationName || q.contact, other: q.organizationName ? q.contact : '' })),
    },
    CONTRACT: {
        plural: 'contracts',
        series: 'contract',
        queryKey: (params) => queryKeys.contracts.list({ ...params, picker: 'pdf' }),
        search: async (params) => (await contractService.list(params)).data.map((c) => ({ id: c.id, number: c.contractNumber, name: c.organizationName || c.contractTitle, other: c.organizationName ? c.contractTitle : '' })),
    },
};

const optionOf = (found: FoundRecord, withNumber: boolean): PickerOption => {
    const number = withNumber ? found.number : '';
    return { id: found.id, label: [number, found.name].filter(Boolean).join(' · '), title: number || found.name, subtitle: number ? found.name : found.other };
};

/** Picks the record of the template's module that the builder previews with. */
export function RecordPicker({ module, value, onChange }: { module: PdfModule; value: PickedRecord | null; onChange: (record: PickedRecord | null) => void }) {
    const showNumber = useShowRecordNumber();
    const [input, setInput] = useState('');
    const [search, setSearch] = useState('');
    const source = SOURCES[module];

    useEffect(() => {
        const timer = window.setTimeout(() => setSearch(input.trim()), 300);
        return () => window.clearTimeout(timer);
    }, [input]);

    const params = { page: 1, limit: 10, search: search || undefined, sortBy: 'createdAt', sortOrder: 'desc' as const };
    const { data, isFetching } = useQuery({ queryKey: source.queryKey(params), queryFn: () => source.search(params), staleTime: 30_000 });
    const withNumber = showNumber(source.series);
    const options = useMemo(() => (data ?? []).map((found) => optionOf(found, withNumber)), [data, withNumber]);

    return (
        <Autocomplete<PickedRecord>
            size="small"
            options={options}
            value={value}
            loading={isFetching}
            filterOptions={(x) => x}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            getOptionLabel={(o) => o.label}
            onInputChange={(_e, next, reason) => {
                if (reason === 'input') setInput(next);
            }}
            onChange={(_e, next) => onChange(next ? { id: next.id, label: next.label } : null)}
            renderOption={(props, o) => {
                const { key, ...rest } = props;
                const found = 'title' in o ? (o as PickerOption) : null;
                return (
                    <Box component="li" key={key} {...rest} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start !important' }}>
                        <Typography sx={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>{found ? found.title : o.label}</Typography>
                        {found?.subtitle && <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>{found.subtitle}</Typography>}
                    </Box>
                );
            }}
            noOptionsText={search ? `No matching ${source.plural}` : `Type to search ${source.plural}`}
            renderInput={(params) => <TextField {...params} placeholder={`Search ${source.plural}…`} sx={{ ...inputSx, minWidth: 220 }} slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, 'aria-label': 'Preview record' } }} />}
        />
    );
}
