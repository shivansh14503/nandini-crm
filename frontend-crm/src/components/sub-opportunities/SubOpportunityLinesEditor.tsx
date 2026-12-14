'use client';

import React from 'react';
import { Alert, Autocomplete, Box, Checkbox, Chip, Divider, FormControlLabel, Paper, TextField, Typography } from '@mui/material';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { SUMMARY_LINE_COLORS } from '@/components/forms/rhf/CrmLineItemsReadOnly';
import { useDropdownOptionLabel } from '@/hooks/queries/useFormConfigs';
import { LINE_ITEM_LABELS as LABELS, LINE_ITEM_TAX_RATE_CATEGORY, lineItemSummaryLines, summaryLineText } from '@/lib/line-items';
import type { LineItem } from '@/types/lineItem.types';
import type { BillableParentLine, SubOpportunityPreview } from '@/types/subOpportunity.types';
import { fmtNumber } from '@/utils/formats';
import { splitSerials } from '@/utils/tallySerial';
import { money } from './subOpportunityUi';

/** What the user has set for one parent line. */
export interface SubLineDraft {
    included: boolean;
    /** As typed. */
    quantity: string;
    /** A line with several Tally serials: the ones on this invoice. */
    serials: string[];
    description: string;
    note: string;
}

/** A parent line with several Tally serials: the invoice says which of them it covers. */
export const isMultiSerial = (line: Pick<BillableParentLine, 'tallySerialNo'>) => splitSerials(line.tallySerialNo).length > 1;

/** A new draft of a parent line: all that is left of it, with its serials left, description and note. */
export const draftOf = (line: BillableParentLine, included: boolean): SubLineDraft => ({
    included,
    quantity: String(line.left),
    serials: isMultiSerial(line) ? line.serialsLeft : [],
    description: line.description,
    note: line.note,
});

const qty = (n: number) => fmtNumber(n, { maxDecimals: 2 });

export interface SubOpportunityLinesEditorProps {
    /** The parent's lines this sub-opportunity may bill (something left, or already on it). */
    lines: readonly BillableParentLine[];
    drafts: Readonly<Record<string, SubLineDraft>>;
    onChange: (lineId: string, patch: Partial<SubLineDraft>) => void;
    /** The server's answer for the lines as they are (amounts, totals, what a save would refuse). */
    preview: SubOpportunityPreview | undefined;
    /** Problems of each line, by parent line id. */
    lineIssues: Readonly<Record<string, string>>;
    /** Problems of the whole sub-opportunity (no lines, more than is left on the opportunity). */
    issues: readonly string[];
}

/**
 * The lines of a sub-opportunity (CRM-473): the parent opportunity's lines, each ticked to bill it, with a quantity up
 * to what is left of it. Product, Rate, Discount and GST are the parent's and can't change; a line with several Tally
 * serials picks the ones this invoice covers. Amounts and the Summary Breakdown come from the server's preview, so they
 * are exactly what the save stores (Lump Sum Discount shared out, Round Off as the parent's).
 */
export function SubOpportunityLinesEditor({ lines, drafts, onChange, preview, lineIssues, issues }: SubOpportunityLinesEditorProps) {
    const taxLabel = useDropdownOptionLabel(LINE_ITEM_TAX_RATE_CATEGORY);
    const amountOf = (lineId: string) => preview?.lineItems.find((l) => l.parentLineItemId === lineId);
    const summary = preview
        ? lineItemSummaryLines({ ...preview, lineItems: preview.lineItems.map((l, i) => ({ ...l, id: String(i) }) as LineItem) }, preview.gstType)
        : [];

    if (lines.length === 0) {
        return <Typography sx={{ fontSize: '0.86rem', color: 'var(--mui-palette-text-muted)' }}>Nothing is left to bill on this opportunity.</Typography>;
    }

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-secondary)' }}>
                Tick the lines this invoice covers and lower a quantity to bill only part of a line. Product, Rate, Discount and GST
                stay as on the opportunity.
            </Typography>

            {lines.map((line) => {
                const draft = drafts[line.id];
                if (!draft) return null;
                const computed = draft.included ? amountOf(line.id) : undefined;
                const issue = draft.included ? lineIssues[line.id] : undefined;
                const multi = isMultiSerial(line);
                const serialOptions = [...new Set([...line.serialsLeft, ...draft.serials])];
                return (
                    <Paper
                        key={line.id}
                        variant="outlined"
                        sx={{
                            p: { xs: 1.5, md: 2 },
                            borderRadius: '10px',
                            borderColor: issue ? 'var(--mui-palette-error-main)' : draft.included ? 'var(--mui-palette-primary-softBorder)' : 'var(--mui-palette-border-main)',
                            backgroundColor: draft.included ? 'var(--mui-palette-background-paper)' : 'var(--mui-palette-background-subtle)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 1.5,
                        }}
                    >
                        <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
                            <FormControlLabel
                                sx={{ m: 0, alignItems: 'flex-start', minWidth: 0, flex: '1 1 260px' }}
                                control={<Checkbox checked={draft.included} onChange={(e) => onChange(line.id, { included: e.target.checked })} sx={{ p: 0.5, mr: 1 }} />}
                                label={
                                    <Box sx={{ minWidth: 0, pt: 0.4 }}>
                                        <Typography sx={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{line.productName || '—'}</Typography>
                                        <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25 }}>
                                            {LABELS.rate} {money(line.rate)}
                                            {line.discount > 0 && ` · ${LABELS.discount} ${line.discountType === 'amount' ? money(line.discount) : `${qty(line.discount)}%`}`}
                                            {line.taxRate && ` · ${LABELS.taxRate} ${taxLabel(line.taxRate)}`}
                                        </Typography>
                                    </Box>
                                }
                            />
                            <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', alignItems: 'center' }}>
                                <Chip size="small" label={`Ordered ${qty(line.ordered)}`} sx={{ fontWeight: 600, fontSize: '0.72rem' }} />
                                {line.billed > 0 && <Chip size="small" label={`On other invoices ${qty(line.billed)}`} sx={{ fontWeight: 600, fontSize: '0.72rem' }} />}
                                <Chip
                                    size="small"
                                    label={`Left ${qty(line.left)}`}
                                    sx={{ fontWeight: 700, fontSize: '0.72rem', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-900)' }}
                                />
                            </Box>
                        </Box>

                        {draft.included && (
                            <>
                                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'minmax(0, 180px) minmax(0, 1fr)' }, gap: 1.5, alignItems: 'start' }}>
                                    <TextField
                                        size="small"
                                        type="number"
                                        label={LABELS.quantity}
                                        value={draft.quantity}
                                        onChange={(e) => onChange(line.id, { quantity: e.target.value })}
                                        slotProps={{ htmlInput: { min: 0, max: line.left, step: 'any' } }}
                                        helperText={`Up to ${qty(line.left)}`}
                                        fullWidth
                                    />
                                    {multi && (
                                        <Autocomplete
                                            multiple
                                            size="small"
                                            limitTags={2}
                                            options={serialOptions}
                                            value={draft.serials}
                                            onChange={(_, value) => onChange(line.id, { serials: value })}
                                            renderInput={(params) => (
                                                <TextField {...params} label={`${LABELS.tallySerialNo}s on this invoice`} helperText="Pick the serials this invoice covers." />
                                            )}
                                        />
                                    )}
                                </Box>
                                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 2fr) minmax(0, 1fr)' }, gap: 1.5 }}>
                                    <LongTextInput label={LABELS.description} inputLabel={LABELS.description} value={draft.description} onChange={(description) => onChange(line.id, { description })} />
                                    <LongTextInput label={LABELS.note} inputLabel={LABELS.note} value={draft.note} onChange={(note) => onChange(line.id, { note })} />
                                </Box>
                                <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap', alignItems: 'baseline' }}>
                                    <Typography sx={{ fontSize: '0.8rem', color: issue ? 'var(--mui-palette-error-main)' : 'var(--mui-palette-text-secondary)', minWidth: 0 }}>
                                        {issue ?? (computed ? `${LABELS.grossAmount} ${money(computed.grossAmount)}${computed.discountAmount > 0 ? ` − ${money(computed.discountAmount)}` : ''}` : '')}
                                    </Typography>
                                    <Typography sx={{ fontSize: '0.88rem', fontWeight: 800, color: 'var(--crm-slate-900)', fontVariantNumeric: 'tabular-nums' }}>
                                        {LABELS.taxableAmount}: {computed ? money(computed.taxableAmount) : '—'}
                                    </Typography>
                                </Box>
                            </>
                        )}
                    </Paper>
                );
            })}

            {issues.map((message) => (
                <Alert key={message} severity="error" sx={{ borderRadius: '10px' }}>
                    {message}
                </Alert>
            ))}

            {summary.length > 0 && (
                <Paper
                    variant="outlined"
                    sx={{ p: 2.5, borderRadius: '10px', borderColor: 'var(--mui-palette-primary-softBorder)', backgroundColor: 'var(--mui-palette-background-subtle)', maxWidth: 420, ml: { md: 'auto' }, width: '100%' }}
                >
                    <Typography sx={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--crm-text-blue-900)', mb: 1.5 }}>Summary Breakdown</Typography>
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.2 }}>
                        {summary.map((row) => (
                            <React.Fragment key={row.key}>
                                {row.tone === 'grand' && <Divider />}
                                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2 }}>
                                    <Typography sx={{ fontSize: '0.8rem', fontWeight: row.tone === 'grand' ? 700 : 400, color: 'var(--mui-palette-text-secondary)', minWidth: 0 }}>
                                        {row.label}
                                    </Typography>
                                    <Typography sx={{ fontSize: '0.86rem', fontWeight: row.tone === 'grand' ? 800 : 600, color: SUMMARY_LINE_COLORS[row.tone], whiteSpace: 'nowrap' }}>
                                        {summaryLineText(row, money)}
                                    </Typography>
                                </Box>
                            </React.Fragment>
                        ))}
                    </Box>
                    <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-muted)', mt: 1.5 }}>
                        The opportunity&apos;s Lump Sum Discount is shared out by amount; Round Off follows the opportunity.
                    </Typography>
                </Paper>
            )}
        </Box>
    );
}
