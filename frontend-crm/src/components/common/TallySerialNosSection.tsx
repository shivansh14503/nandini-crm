'use client';

import { Box, Chip, Tooltip, Typography } from '@mui/material';
import ConfirmationNumberOutlinedIcon from '@mui/icons-material/ConfirmationNumberOutlined';
import { useQuery } from '@tanstack/react-query';
import { SectionCard } from '@/components/forms';
import { LINE_ITEM_LABELS } from '@/lib/line-items';
import { recordLookupService } from '@/services/recordLookup.service';
import { splitSerials } from '@/utils/tallySerial';

/** One serial the section lists, with the product (and deal) it came from. */
export interface TallySerialEntry {
    serialNo: string;
    productName?: string;
    opportunityCode?: string;
}

/** Each serial once, in order, from an opportunity's line items (several per line are comma separated, CRM-443). */
export function lineItemSerials(lines: readonly { tallySerialNo?: string; productName?: string }[] | undefined): TallySerialEntry[] {
    const seen = new Set<string>();
    return (lines ?? []).flatMap((line) =>
        splitSerials(line.tallySerialNo)
            .filter((serialNo) => (seen.has(serialNo) ? false : (seen.add(serialNo), true)))
            .map((serialNo) => ({ serialNo, productName: line.productName })),
    );
}

/** The serials of an organization: those linked to it through its opportunities' line items (CRM-448). */
export function useOrganizationTallySerials(organizationId: string | undefined): TallySerialEntry[] | undefined {
    const { data } = useQuery({
        queryKey: ['lookups', 'tally-serials', organizationId] as const,
        queryFn: ({ signal }) => recordLookupService.tallySerials(organizationId!, signal),
        enabled: Boolean(organizationId),
        staleTime: 30 * 1000,
    });
    return data;
}

/**
 * The record's "Tally Serial No" field on its detail view (CRM-446): every Tally serial of the products linked to the
 * record, read only (they are entered on the opportunity's line items). `serials` undefined: still loading or not
 * allowed, and the section stays hidden.
 */
export function TallySerialNosSection({ serials }: { serials: readonly TallySerialEntry[] | undefined }) {
    if (!serials) return null;
    return (
        <SectionCard icon={<ConfirmationNumberOutlinedIcon sx={{ fontSize: 18 }} />} label={LINE_ITEM_LABELS.tallySerialNo}>
            {serials.length === 0 ? (
                <Typography sx={{ fontSize: '0.84rem', color: 'var(--mui-palette-text-muted)' }}>No Tally serial numbers on its products yet.</Typography>
            ) : (
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, minWidth: 0 }}>
                    {serials.map((serial) => {
                        const from = [serial.productName, serial.opportunityCode].filter(Boolean).join(' · ');
                        const chip = (
                            <Chip
                                size="small"
                                label={serial.serialNo}
                                sx={{
                                    fontWeight: 600,
                                    fontVariantNumeric: 'tabular-nums',
                                    backgroundColor: 'var(--mui-palette-background-subtle)',
                                    border: '1px solid var(--mui-palette-border-main)',
                                    color: 'var(--crm-slate-900)',
                                }}
                            />
                        );
                        return from ? (
                            <Tooltip key={serial.serialNo} title={from} arrow>
                                {chip}
                            </Tooltip>
                        ) : (
                            <Box key={serial.serialNo} component="span">
                                {chip}
                            </Box>
                        );
                    })}
                </Box>
            )}
        </SectionCard>
    );
}
