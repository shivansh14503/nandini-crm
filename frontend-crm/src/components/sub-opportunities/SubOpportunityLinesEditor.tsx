'use client';

import React from 'react';
import { Alert, Autocomplete, Box, Checkbox, Chip, Divider, FormControlLabel, Paper, TextField, Tooltip, Typography } from '@mui/material';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { fieldSx } from '@/components/forms/FormField';
import { LockedInputs } from '@/components/forms/LockedInputs';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { SUMMARY_LINE_COLORS } from '@/components/forms/rhf/CrmLineItemsReadOnly';
import { useLineProducts } from '@/components/forms/rhf/lineItemCategories';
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
    /** The quantity billed, or the amount for a line split by amount (CRM-614), as typed. */
    share: string;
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
    share: String(line.left),
    serials: isMultiSerial(line) ? line.serialsLeft : [],
    description: line.description,
    note: line.note,
});

const qty = (n: number) => fmtNumber(n, { maxDecimals: 2 });
/** A figure of a line in its unit: rupees for a line split by amount, else a quantity. */
const shareText = (line: Pick<BillableParentLine, 'billBy'>, n: number) => (line.billBy === 'amount' ? money(n) : qty(n));
const labelSx = { fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', mb: 0.5 } as const;

/**
 * A line's Tally Serial No, laid out as on the opportunity's lines (CRM-613): its label with the ⓘ tooltip in place of
 * a hint line, one line tall beside the Description. A line with several serials picks the ones this invoice covers
 * (chips that scroll inside the box); a single serial goes on every part, so it shows locked. A line of a product that
 * shows the field (Show Tally Serial No) but has no serial on the opportunity yet shows it locked and empty: the serial
 * is put on the opportunity's line.
 */
function SubLineSerialField({ line, draft, onChange }: { line: BillableParentLine; draft: SubLineDraft; onChange: (serials: string[]) => void }) {
    const multi = isMultiSerial(line);
    const hint = multi
        ? 'Pick the serials of this line this invoice covers. Serials on other sub-opportunities are not offered.'
        : line.tallySerialNo.trim()
          ? 'The line’s serial goes on every invoice that bills part of it.'
          : 'No serial on the opportunity’s line yet. Add it there and it shows here.';
    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ ...labelSx, display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <span>{LABELS.tallySerialNo}</span>
                <Tooltip title={hint} placement="top" enterTouchDelay={0}>
                    <InfoOutlinedIcon
                        aria-label={hint}
                        tabIndex={0}
                        sx={{ fontSize: 13, color: 'var(--mui-palette-text-muted)', cursor: 'help', '&:hover, &:focus-visible': { color: 'var(--crm-text-blue-700)' } }}
                    />
                </Tooltip>
            </Typography>
            {multi ? (
                <Autocomplete
                    multiple
                    size="small"
                    limitTags={2}
                    filterSelectedOptions
                    options={[...new Set([...line.serialsLeft, ...draft.serials])]}
                    value={draft.serials}
                    onChange={(_, value) => onChange(value)}
                    renderInput={(params) => (
                        <TextField
                            {...params}
                            placeholder={draft.serials.length ? '' : 'Pick serials'}
                            slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, 'aria-label': LABELS.tallySerialNo } }}
                            sx={[fieldSx, { '& .MuiAutocomplete-inputRoot': { maxHeight: 40, overflowY: 'auto' } }]}
                        />
                    )}
                />
            ) : (
                <LockedInputs locked>
                    <TextField size="small" fullWidth value={line.tallySerialNo} slotProps={{ htmlInput: { 'aria-label': LABELS.tallySerialNo } }} sx={fieldSx} />
                </LockedInputs>
            )}
        </Box>
    );
}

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
 * to what is left of it, or for a service (Product Type Service, CRM-614) an amount up to what is left of its Gross
 * Amount. Product, Rate, Discount and GST are the parent's and can't change; a line with several Tally serials picks
 * the ones this invoice covers. Amounts and the Summary Breakdown come from the server's preview, so they
 * are exactly what the save stores (Lump Sum Discount shared out, Round Off as the parent's).
 */
export function SubOpportunityLinesEditor({ lines, drafts, onChange, preview, lineIssues, issues }: SubOpportunityLinesEditorProps) {
    const taxLabel = useDropdownOptionLabel(LINE_ITEM_TAX_RATE_CATEGORY);
    // Tally Serial No shows as on the opportunity's lines (CRM-625): for a product with Show Tally Serial No = Yes, or a
    // line that already holds a serial.
    const { products } = useLineProducts(lines.map((line) => ({ productId: line.productId ?? '' })));
    const serialShownFor = new Set(products.filter((p) => p.showTallySerial === 'Yes').map((p) => p.id));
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
                Tick the lines this invoice covers. To bill only part of a line, lower its quantity, or for a service its amount.
                Product, Rate, Discount and GST stay as on the opportunity.
            </Typography>

            {lines.map((line) => {
                const draft = drafts[line.id];
                if (!draft) return null;
                const computed = draft.included ? amountOf(line.id) : undefined;
                const issue = draft.included ? lineIssues[line.id] : undefined;
                const byAmount = line.billBy === 'amount';
                const hasSerial = line.tallySerialNo.trim() !== '' || Boolean(line.productId && serialShownFor.has(line.productId));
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
                                <Chip size="small" label={`Ordered ${shareText(line, line.ordered)}`} sx={{ fontWeight: 600, fontSize: '0.72rem' }} />
                                {line.billed > 0 && <Chip size="small" label={`On other invoices ${shareText(line, line.billed)}`} sx={{ fontWeight: 600, fontSize: '0.72rem' }} />}
                                <Chip
                                    size="small"
                                    label={`Left ${shareText(line, line.left)}`}
                                    sx={{ fontWeight: 700, fontSize: '0.72rem', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-900)' }}
                                />
                            </Box>
                        </Box>

                        {draft.included && (
                            <>
                                <Box sx={{ maxWidth: { sm: 220 } }}>
                                    <TextField
                                        size="small"
                                        type="number"
                                        label={byAmount ? 'Amount' : LABELS.quantity}
                                        value={draft.share}
                                        onChange={(e) => onChange(line.id, { share: e.target.value })}
                                        slotProps={{ htmlInput: { min: 0, max: line.left, step: 'any' } }}
                                        helperText={byAmount ? `Up to ${money(line.left)} of its ${LABELS.grossAmount}` : `Up to ${qty(line.left)}`}
                                        fullWidth
                                    />
                                </Box>
                                {/*
                                  * As on the opportunity's lines (CRM-450 / CRM-613): Description on the left, two units tall; Tally
                                  * Serial No and Note stacked on the right, one unit each, edges level with the Description's. A line
                                  * with no serial has Description and Note side by side.
                                  */}
                                <Box
                                    sx={{
                                        display: 'grid',
                                        gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) minmax(0, 1fr)' },
                                        ...(hasSerial ? { gridTemplateRows: { sm: 'auto 1fr' } } : {}),
                                        gap: 2,
                                        rowGap: hasSerial ? 1 : 2,
                                    }}
                                >
                                    <Box sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', gridRow: { sm: hasSerial ? 'span 2' : 'auto' } }}>
                                        <Typography sx={labelSx}>{LABELS.description}</Typography>
                                        <LongTextInput label={LABELS.description} value={draft.description} onChange={(description) => onChange(line.id, { description })} fillHeight />
                                    </Box>
                                    {hasSerial && <SubLineSerialField line={line} draft={draft} onChange={(serials) => onChange(line.id, { serials })} />}
                                    <Box sx={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                                        <Typography sx={labelSx}>{LABELS.note}</Typography>
                                        <LongTextInput
                                            label={LABELS.note}
                                            value={draft.note}
                                            onChange={(note) => onChange(line.id, { note })}
                                            minRows={hasSerial ? 1 : undefined}
                                            fillHeight
                                        />
                                    </Box>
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
