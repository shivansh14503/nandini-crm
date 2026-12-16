'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Alert,
    Autocomplete,
    Box,
    Button,
    Checkbox,
    Chip,
    Divider,
    FormControl,
    Link,
    FormHelperText,
    IconButton,
    InputAdornment,
    MenuItem,
    Paper,
    Select,
    TextField,
    Tooltip,
    Typography,
    type AutocompleteRenderInputParams,
    type SxProps,
    type Theme,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ClearIcon from '@mui/icons-material/Clear';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { useFormContext, useFormState, useWatch, type FieldErrors, type Path, type PathValue } from 'react-hook-form';

import { FormField, fieldSx } from '../FormField';
import { LookupField } from '../LookupField';
import { LockAdornment } from '../LockedField';
import { ProductLookupModal } from '@/components/common/lookup/PresetLookupModals';
import { useDragReorder } from '@/components/settings/form-customization/useDragReorder';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/hooks/queries/queryKeys';
import { useLookupSuggestions } from '@/hooks/queries/useRecordLookups';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { recordLookupService, type TallySerialLookupItem } from '@/services/recordLookup.service';
import { filterSerialSuggestions, joinSerials, serialSuggestionDetail, splitSerials } from '@/utils/tallySerial';
import { useOrganizationTallySerials } from '@/hooks/queries/useOrganizationTallySerials';
import { autofillText, sameAutofillValue } from '@/utils/pickerAutofill';
import { useTallySerialChecks } from '@/hooks/useFieldChecks';
import { fieldCheckIssue, TALLY_SERIAL_FIELD } from '@/lib/field-checks/fieldChecks';
import { useDropdownOptionLabel, useDropdownOptions } from '@/hooks/queries/useFormConfigs';
import { useCompanySettings } from '@/hooks/queries/useCompanySettings';
import { useOrganization } from '@/hooks/queries/useOrganizations';
import { useQuotationCurrencies } from '@/hooks/queries/useCurrencies';
import { sameName, useFieldRecords } from './useFieldRecords';
import { isActiveProduct, type Product } from '@/types/product.types';
import type { LineItem, LineItemsValues } from '@/types/lineItem.types';
import { FIELD_MAX_LENGTH, FIELD_SIZE_WIDTH } from '../fieldSizing';
import { useFormMode } from '@/context/FormModeContext';
import { isHiddenField, useFormConfigContext } from '@/context/FormConfigContext';
import { CrmLineItemsReadOnly } from './CrmLineItemsReadOnly';
import { LongTextInput } from '../LongTextInput';
import { fmtDay, fmtMoney, fmtNumber, useDisplayFormats } from '@/utils/formats';
import {
    computeLineItem,
    currencyCodeOf,
    customerStateOf,
    currencySymbolOf,
    DEFAULT_CURRENCY,
    GST_TYPE_LABELS,
    gstTypeFor,
    LINE_ITEM_DISCOUNT_TYPE_LABELS,
    LINE_ITEM_LABELS as LABELS,
    LINE_ITEM_TAX_RATE_CATEGORY,
    LINE_ITEM_TAX_RATES,
    LINE_ITEM_TOTAL_LABELS as TOTAL_LABELS,
    lineItemSummary,
    newLineItem,
    normalizeTaxRate,
    roundMoney,
    roundOffText,
    summaryTaxLines,
    toGstType,
    toRoundOff,
    type GstType,
} from '@/lib/line-items';
import { LINE_ITEM_DISCOUNT_TYPES, type LineItemDiscountType } from '@/lib/line-items/lineItemMath';
import { convertAmounts, emptyConversionMemo, rateFromRupees } from '@/lib/line-items/currencyConversion';
import { chargesGst, currencyLabel, findCurrency, NO_GST_RATE, rateDecimals } from '@/lib/currencies';
import { exchangeRateIssue } from '@/validations/quotation.schema';
import { RATE_SOURCE_INFO, RATE_SOURCE_LABELS, type QuotationCurrency } from '@/types/currency.types';
import { hasCategory, LINE_ITEM_CATEGORY_FIELD, lineProductIdsOf, orphanedCategories, useLineProducts, WRITTEN_LINE_TOTALS } from './lineItemCategories';

/**
 * Line items of opportunities and quotations (Jira CRM-111): one editor, one set of fields, labels, API keys and
 * calculations wherever line items are edited (the view page and the drawers read the same values).
 *
 * - One empty line is always there (no "add a product" placeholder); "Add Product Line" adds more.
 * - With more than one line, lines can be dragged by their grip (touch too) and removed; with a single line the grip,
 *   the Action column and its remove button are hidden.
 * - Rate is the product's MRP (not editable); a product without an MRP, or a typed product, takes a typed Rate.
 * - Gross Amount = Quantity × Rate and Taxable Amount = Gross Amount − Discount are computed, never typed. Discount is
 *   a Percentage of the Gross Amount or an Amount off the line (a dropdown beside it); the amount it comes to shows
 *   under a percentage.
 * - GST offers the Product Catalog's Tax Rate options; a product with a Tax Rate sets it and it can't be changed.
 * - Only Discount, Description and Note may be left empty.
 * - Summary Breakdown: Total Taxable Amount, Lump Sum Discount (typed), Actual (Before Tax), a GST line per rate
 *   (IGST when the customer's state differs from the Company State, else CGST + SGST), Round Off (a checkbox, on by
 *   default) and the Grand Total. The server recomputes all of it with the same math (lib/line-items/lineItemMath).
 * - On a record with a Product Category (opportunities, `productCategories`), the catalog and the suggestions offer
 *   only products of the selected categories, and a change that leaves a category without a line removes the
 *   category too (CRM-173 / CRM-177, see ./lineItemCategories). Quotations follow theirs the same way (CRM-253).
 */

export type CrmLineItem = LineItem;
export type CrmLineItemsValues = LineItemsValues;
// Backward compatibility alias
export type CrmLineItemsData = CrmLineItemsValues;

/** Messages of one line's fields (index-aligned with the lines). */
export type LineItemErrors = (Partial<Record<keyof LineItem, string>> | undefined)[];

export interface CrmLineItemsEditorProps {
    value: CrmLineItemsValues;
    onChange: <K extends keyof CrmLineItemsValues>(field: K, val: CrmLineItemsValues[K]) => void;
    /** A message about the line items as a whole. */
    error?: string;
    /** Field messages per line. */
    lineErrors?: LineItemErrors;
    /**
     * Quotations: shows the Currency picker, the Exchange Rate of a currency other than INR (CRM-291) and the amounts
     * in that currency; outside INR there is no GST. Opportunities have no currency (₹).
     */
    withCurrency?: boolean;
    /** The Exchange Rate's message (a quotation in another currency than INR). */
    exchangeRateError?: string;
    /**
     * How GST is split: IGST, CGST + SGST, or null for plain GST (no Company State or customer state). Undefined while the company or
     * customer state is still loading: the record's saved `gstType` is used until then.
     */
    gstType?: GstType | null;
    /**
     * The record's Product Category (CRM-173): only products of these categories can be picked. Undefined: any
     * product (records without a Product Category).
     */
    productCategories?: readonly string[];
    /** Categories a line change left without a line (removed line, cleared or replaced product): take them out. */
    onReleaseProductCategories?: (categories: string[]) => void;
    /** How to add a product of another category, after the list of categories (default: the opportunity's Basic tab). */
    productCategoryHint?: string;
    /**
     * The lines can't be changed here (CRM-284: a new quotation takes them from its opportunity): shown as on a view
     * page, with `lockedHint` above them. Currency stays editable.
     */
    locked?: boolean;
    lockedHint?: string;
    /**
     * Opportunities (CRM-390): a line whose product has Show Tally Serial No = Yes shows a Tally Serial No (CRM-537),
     * required when its Tally Serial Required is Yes too (CRM-445), picked from the organization's serials (`organizationId`, CRM-448) or typed.
     */
    tallySerial?: { organizationId?: string };
}

export interface CrmLineItemsSectionProps {
    value?: CrmLineItemsValues;
    onChange?: <K extends keyof CrmLineItemsValues>(field: K, val: CrmLineItemsValues[K]) => void;
    form?: Partial<CrmLineItemsValues>;
    setField?: <K extends keyof CrmLineItemsValues>(key: K, value: CrmLineItemsValues[K]) => void;
    error?: string;
    withCurrency?: boolean;
    gstType?: GstType | null;
    /** In a form: the lines follow the form's Product Category field (CRM-173). Opportunities and quotations. */
    followProductCategory?: boolean;
    /** See CrmLineItemsEditorProps.productCategoryHint. */
    productCategoryHint?: string;
    /** See CrmLineItemsEditorProps.locked / lockedHint. */
    locked?: boolean;
    lockedHint?: string;
    /** In a form: each line has a Tally Serial No (opportunities, CRM-390). See CrmLineItemsEditorProps.tallySerial. */
    withTallySerial?: boolean;
}

/** Whose address decides the GST split in a form: quotations their own, opportunities their organization's. */
export type GstCustomerSource = 'record' | 'organization';

export { parseTaxRate } from '@/lib/line-items';

export const DEFAULT_LINE_ITEMS_VALUES: CrmLineItemsValues = {
    lineItems: [],
    lumpSumDiscount: 0,
    roundOff: true,
    totalAmount: 0,
    totalDiscount: 0,
    subtotal: 0,
    actualBeforeTax: 0,
    totalTax: 0,
    gstType: null,
    roundOffAmount: 0,
    grandTotal: 0,
};

/** The totals the editor writes (with the lines), in the Summary Breakdown's order. */
const WRITTEN_TOTALS = WRITTEN_LINE_TOTALS;

/** What a line takes from a catalog product: a Product (the catalog popup) or a lookup suggestion (typed name). */
type CatalogProduct = Pick<Product, 'id' | 'productName'> & {
    mrp?: string | null;
    taxRate?: string | null;
    description?: string | null;
    status?: string | null;
    productCategory?: string | null;
    /** Yes: the line shows a Tally Serial No (CRM-537). */
    showTallySerial?: string | null;
    /** Yes (with showTallySerial Yes): the shown Tally Serial No is needed (CRM-391 / CRM-445). */
    tallySerialRequired?: string | null;
    /** Yes: the line may hold several Tally Serial Nos (CRM-443). */
    multipleTallySerials?: string | null;
};

/** The catalog Rate of a product: its MRP (0 when it has none). */
const catalogRate = (product: CatalogProduct | undefined): number => Math.max(0, Number(product?.mrp) || 0);
/** The catalog GST of a product: its Tax Rate (blank when it has none). */
const catalogTaxRate = (product: CatalogProduct | undefined): string => normalizeTaxRate(product?.taxRate);
const NO_SUGGESTIONS: never[] = [];
const sameProductName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

interface ProductNameInputProps {
    value: string;
    /** A typed name, with the active catalog product of exactly that name when one is known. */
    onChange: (name: string, match: CatalogProduct | undefined) => void;
    /** An active product of exactly the typed name arrived after the name was typed: fill the line from it. */
    onExactMatch: (product: CatalogProduct) => void;
    /** The line's linked product id. */
    productId?: string;
    onLookupClick: () => void;
    onClear: () => void;
    /** Only products of these categories are suggested and matched (CRM-173); none while it is empty. */
    productCategories?: readonly string[];
}

/**
 * A line's Product input. Suggestions are the server's active products matching the typed text (CRM-153: no catalog
 * download), asked only once the input has been used. A typed exact name fills the line from that product: at once
 * when it is among the suggestions, else when `GET /api/lookups/products?name=` answers (and the line still holds it).
 */
function ProductNameInput({ value, onChange, onExactMatch, productId, onLookupClick, onClear, productCategories }: ProductNameInputProps) {
    const [used, setUsed] = useState(false);
    // The name the user typed last (a saved line's name is never matched on its own, so opening a form changes nothing).
    const [typed, setTyped] = useState<string | null>(null);
    const noCategory = productCategories !== undefined && productCategories.length === 0;
    const suggestions = useLookupSuggestions('product', value, { enabled: used && !noCategory, productCategories });
    const items = noCategory ? NO_SUGGESTIONS : suggestions.items;
    const options = useMemo(() => {
        const seen = new Set<string>();
        const out: string[] = [];
        for (const p of items) {
            const key = p.productName.trim().toLowerCase();
            if (!key || seen.has(key)) continue;
            seen.add(key);
            out.push(p.productName);
        }
        return out;
    }, [items]);

    // Exact name not among the suggestions: ask for it once typing pauses.
    const settled = useDebouncedValue(typed ?? '', 250);
    const awaitingExact = typed !== null && typed.trim() !== '' && typed === value && !productId;
    const { data: named } = useQuery({
        queryKey: [...queryKeys.products.lists(), 'lookup-name', settled.trim().toLowerCase()] as const,
        queryFn: ({ signal }) => recordLookupService.products({ name: settled, limit: 5 }, signal),
        enabled: awaitingExact && settled === typed,
        staleTime: 30 * 1000,
    });
    const inCategories = (p: CatalogProduct) => productCategories === undefined || hasCategory(productCategories, p.productCategory);
    useEffect(() => {
        if (!awaitingExact || settled !== typed || !named) return;
        // Same rule as a typed suggestion: an active product whose name is exactly the text (of a selected category).
        const match = named.find((p) => isActiveProduct(p) && p.productName === typed && inCategories(p));
        if (match) onExactMatch(match);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- fires when the answer for the typed name arrives
    }, [named, awaitingExact, settled, typed]);
    // A typed catalog name of a category that isn't selected stays a typed product: say why it wasn't linked.
    const outside =
        awaitingExact && settled === typed && named ? named.find((p) => isActiveProduct(p) && p.productName === typed && !inCategories(p)) : undefined;

    // A long name is cut off with an ellipsis in the input, so hovering shows it in full.
    return (
        <Tooltip title={value.length > 28 ? value : ''} placement="top" enterDelay={400} disableInteractive>
            <Box sx={{ minWidth: 0 }}>
                <LookupField
                    value={value}
                    onChange={(name) => {
                        setUsed(true);
                        setTyped(name);
                        const match = items.find((p) => sameProductName(p.productName, name));
                        onChange(name, match && isActiveProduct(match) ? match : undefined);
                    }}
                    onInputChange={() => setUsed(true)}
                    options={options}
                    matchMode="none"
                    optionsLoading={!noCategory && suggestions.isFetching}
                    placeholder={noCategory ? 'Select a Product Category first' : 'Type or pick a product'}
                    onLookupClick={onLookupClick}
                    lookupTooltip="Open Product Catalog"
                    onClear={onClear}
                    maxLength={FIELD_MAX_LENGTH.organizationName}
                    required
                />
                {outside && (
                    <FormHelperText sx={{ color: 'var(--mui-palette-warning-main)' }}>
                        {outside.productName} is in Product Category {outside.productCategory || '(none)'}. Add that category to Product Category to pick it.
                    </FormHelperText>
                )}
            </Box>
        </Tooltip>
    );
}

interface TallySerialInputProps {
    /** The line's serial; several are comma separated (`multiple`, CRM-443). */
    value: string;
    onChange: (serial: string) => void;
    /** The organization whose serials are offered (none: type one). */
    organizationId?: string;
    /** The line's product: its serials are listed first. */
    productId?: string;
    /** The product's Show Tally Serial No and Tally Serial Required are Yes (CRM-445 / CRM-537): the red mark. */
    required: boolean;
    /** The product's Multiple Tally Serials is Yes (CRM-443): pick or type several. */
    multiple: boolean;
    error?: string;
}

/**
 * A line's Tally Serial No (CRM-390 / CRM-393 / CRM-448 / CRM-569): the list of every serial already linked to the
 * organization (its Closed Won deals, deals' lines, contracts, development projects; the line's product first) opens
 * when the field is focused and filters as you type; pick one, or type a new one, checked
 * like the Tally Serial No field (Form Builder › Validations, CRM-449: by default 9 digits starting with 7). A product with Multiple Tally Serials takes several, as chips (CRM-443). A typed value that isn't
 * one of the line's saved serials or a listed one is checked as it is typed; the API checks again on save.
 * The field stays one line tall so it lines up beside the Description (CRM-450): how to fill it is in the ⓘ tooltip by
 * its label, not a hint line, and many chips scroll inside the box.
 */
function TallySerialInput({ value, onChange, organizationId, productId, required, multiple, error }: TallySerialInputProps) {
    const [saved] = useState(() => new Set(splitSerials(value)));
    const [draft, setDraft] = useState('');
    const serialRules = useTallySerialChecks();
    /** A typed serial, kept to what the checks allow up front (digits only, the maximum length). */
    const serialDigits = (text: string) => {
        const kept = serialRules.digitsOnly ? text.replace(/\D/g, '') : text;
        return kept.slice(0, serialRules.maxLength ?? FIELD_MAX_LENGTH.tallySerialNo);
    };
    const { serials, loading } = useOrganizationTallySerials(organizationId);
    const options = useMemo(
        () => [...serials].sort((a, b) => Number(Boolean(productId) && b.productId === productId) - Number(Boolean(productId) && a.productId === productId)),
        [serials, productId],
    );
    const chosen = splitSerials(value);
    const issueOf = (serial: string) =>
        saved.has(serial) || serials.some((s) => s.serialNo === serial) ? undefined : fieldCheckIssue(TALLY_SERIAL_FIELD, serialRules.checks, serial, { today: '' });
    const formatIssue = (multiple ? [...chosen, draft.trim()] : [value.trim()]).filter(Boolean).map(issueOf).find(Boolean) ?? null;
    const message = error ?? formatIssue ?? undefined;
    const rule = serialRules.hint;
    const typeHint = multiple ? `${rule ? `${rule} each; ` : ''}press Enter after each` : (rule ?? 'Type the serial');
    const hint = !organizationId
        ? `${typeHint}. Pick the organization to see the serials it already has.`
        : serials.length
          ? `Pick one of the organization’s serials or type a new one${multiple ? ' (several allowed)' : ''}.${rule ? ` ${rule}.` : ''}`
          : `${typeHint}. The organization has no serials yet.`;
    const renderOption = ({ key, ...props }: React.HTMLAttributes<HTMLLIElement> & { key: React.Key }, option: TallySerialLookupItem) => (
        <li key={key} {...props}>
            <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--mui-palette-text-primary)', fontVariantNumeric: 'tabular-nums' }}>{option.serialNo}</Typography>
                {serialSuggestionDetail(option) && (
                    <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>{serialSuggestionDetail(option)}</Typography>
                )}
            </Box>
        </li>
    );
    // The organization's serials open as soon as the field is focused or clicked (CRM-569), with the arrow showing
    // there is a list; typing filters them, and a serial that isn't listed is kept as typed (a new serial).
    const hasList = Boolean(organizationId) && serials.length > 0;
    const suggestProps = { openOnFocus: true, forcePopupIcon: hasList, loading: loading && !hasList } as const;
    const inputProps = (params: AutocompleteRenderInputParams) => ({
        ...params,
        placeholder: multiple && chosen.length ? '' : serials.length ? 'Pick or type a serial' : 'e.g. 765432109',
        error: Boolean(message),
        slotProps: { ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, ...(serialRules.digitsOnly ? { inputMode: 'numeric' as const } : {}), 'aria-label': LABELS.tallySerialNo } },
        sx: [fieldSx, multiple && { '& .MuiAutocomplete-inputRoot': { maxHeight: 40, overflowY: 'auto' } }],
    });

    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', mb: 0.5, display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <span>
                    {LABELS.tallySerialNo}
                    {required && requiredMark}
                </span>
                <Tooltip title={hint} placement="top" enterTouchDelay={0}>
                    <InfoOutlinedIcon aria-label={hint} tabIndex={0} sx={{ fontSize: 13, color: 'var(--mui-palette-text-muted)', cursor: 'help', '&:hover, &:focus-visible': { color: 'var(--crm-text-blue-700)' } }} />
                </Tooltip>
            </Typography>
            {multiple ? (
                <Autocomplete<TallySerialLookupItem | string, true, false, true>
                    multiple
                    freeSolo
                    autoSelect
                    limitTags={2}
                    filterSelectedOptions
                    size="small"
                    {...suggestProps}
                    options={options}
                    value={chosen}
                    inputValue={draft}
                    isOptionEqualToValue={(option, picked) => (typeof option === 'string' ? option : option.serialNo) === (typeof picked === 'string' ? picked : picked.serialNo)}
                    filterOptions={(list, state) => filterSerialSuggestions(list.filter((o): o is TallySerialLookupItem => typeof o !== 'string' && !chosen.includes(o.serialNo)), state.inputValue)}
                    getOptionLabel={(option) => (typeof option === 'string' ? option : option.serialNo)}
                    onInputChange={(_, next, reason) => {
                        if (reason !== 'reset') setDraft(serialDigits(next));
                    }}
                    onChange={(_, picked) => {
                        setDraft('');
                        const next = picked.map((p) => (typeof p === 'string' ? serialDigits(p) : p.serialNo)).filter(Boolean);
                        onChange(joinSerials([...new Set(next)]));
                    }}
                    renderOption={(props, option) => (typeof option === 'string' ? null : renderOption(props, option))}
                    renderValue={(picked, getItemProps) =>
                        picked.map((p, index) => {
                            const { key, ...itemProps } = getItemProps({ index });
                            const serial = typeof p === 'string' ? p : p.serialNo;
                            return <Chip key={key} {...itemProps} size="small" label={serial} color={issueOf(serial) ? 'error' : 'default'} sx={{ fontVariantNumeric: 'tabular-nums' }} />;
                        })
                    }
                    renderInput={(params) => <TextField {...inputProps(params)} />}
                />
            ) : (
                <Autocomplete<TallySerialLookupItem, false, false, true>
                    freeSolo
                    size="small"
                    {...suggestProps}
                    options={options}
                    value={null}
                    inputValue={value}
                    filterOptions={(list, state) => filterSerialSuggestions(list, state.inputValue)}
                    getOptionLabel={(option) => (typeof option === 'string' ? option : option.serialNo)}
                    onInputChange={(_, next, reason) => {
                        if (reason === 'reset') return;
                        onChange(serialDigits(next));
                    }}
                    onChange={(_, picked) => onChange(typeof picked === 'string' ? serialDigits(picked) : (picked?.serialNo ?? ''))}
                    renderOption={renderOption}
                    renderInput={(params) => <TextField {...inputProps(params)} />}
                />
            )}
            {message && <FormHelperText error>{message}</FormHelperText>}
        </Box>
    );
}

// Column template: [grip] Quantity | Product | Rate | Gross Amount | Discount | GST | Taxable Amount [| Action]
// Each column is sized to its content: Quantity, Discount and GST hold a few characters so they stay narrow (capped),
// the amounts share the rest evenly, and Product takes the most room so long catalog names fit (full name on hover).
// A quotation in another currency than INR has no GST column (CRM-291).
const columnsFor = (withGst: boolean) =>
    [
        'minmax(72px, 84px)', // Quantity
        'minmax(260px, 4fr)', // Product
        'minmax(112px, 1fr)', // Rate
        'minmax(120px, 1fr)', // Gross Amount
        'minmax(112px, 128px)', // Discount (value + % / ₹ picker)
        ...(withGst ? ['minmax(92px, 108px)'] : []), // GST
        'minmax(128px, 1fr)', // Taxable Amount
    ].join(' ');
/** Width of the GST column and its gap, taken off the lines' minimum width when there is no GST. */
const GST_COLUMN_ROOM = 104;
const GRIP_COLUMN = '32px';
const ACTION_COLUMN = '56px';

// Every column heading and value is left-aligned (amounts too), as in the view page and the PDF.
const headCellSx = { display: 'flex', alignItems: 'center', justifyContent: 'flex-start', gap: 0.25, minWidth: 0 } as const;
const requiredMark = (
    <Box component="span" aria-hidden sx={{ color: 'var(--mui-palette-error-main)', fontWeight: 700 }}>
        *
    </Box>
);

/** A computed (never typed) amount: same look in every row. */
const computedSx = (strong = false) => ({
    ...fieldSx,
    '& .MuiOutlinedInput-root': {
        ...fieldSx['& .MuiOutlinedInput-root'],
        backgroundColor: strong ? 'var(--mui-palette-primary-soft)' : 'var(--mui-palette-background-hover)',
    },
    '& .MuiInputBase-input': {
        fontWeight: strong ? 700 : 600,
        color: strong ? 'var(--crm-text-blue-900)' : 'var(--mui-palette-text-primary)',
        // Right-aligned like every other number in the row (this sx would otherwise beat the global data-numeric rule).
        textAlign: 'right' as const,
        fontVariantNumeric: 'tabular-nums',
        cursor: 'default',
    },
});

/** A value set by the Product Catalog (Rate from MRP, GST from Tax Rate): read-only, with a lock. */
const lockedSx = {
    ...fieldSx,
    '& .MuiOutlinedInput-root': {
        ...fieldSx['& .MuiOutlinedInput-root'],
        backgroundColor: 'var(--mui-palette-background-hover)',
    },
    // A tight gap beside the lock, so a locked Rate keeps room for its digits in the narrow column.
    '& .MuiOutlinedInput-root.MuiInputBase-adornedStart': { paddingLeft: '10px' },
    '& .MuiInputBase-input': { color: 'var(--mui-palette-text-primary)', cursor: 'default', textOverflow: 'ellipsis' },
};

const errorOutlineSx = { '& .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--mui-palette-error-main)' } };

const actionButtonSx = {
    width: 32,
    height: 32,
    borderRadius: '6px',
    border: '1px solid var(--mui-palette-border-main)',
    color: 'var(--mui-palette-text-secondary)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover': {
        borderColor: 'var(--crm-blue-300)',
        backgroundColor: 'var(--mui-palette-primary-soft)',
        color: 'var(--crm-text-blue-700)',
    },
    '&.Mui-disabled': { opacity: 0.4 },
} as const;

/** The Percentage / Amount picker inside the Discount field. */
const discountTypeSelectSx = {
    fontSize: '0.82rem',
    fontWeight: 600,
    color: 'var(--mui-palette-text-secondary)',
    '& .MuiSelect-select': { py: 0, pr: '18px !important', pl: 0.5, minWidth: 0 },
    '& .MuiSelect-icon': { fontSize: 18, right: -2 },
    '&:hover': { color: 'var(--crm-text-blue-700)' },
} as const;

/**
 * The Percentage / Amount picker. It sits inside the Discount field's end adornment, so MUI's default menu (centred
 * under the tiny ₹ / % trigger, as wide as the trigger) lands half over the Discount input and the GST column. The
 * menu is anchored to the whole Discount field instead: right edges aligned, at least as wide as the field, opening
 * below it, or above it when the viewport has no room underneath. It renders in a portal, so the table's horizontal
 * scroll container and the sticky scrollbar never clip it.
 */
function DiscountTypeSelect({
    value,
    onChange,
    symbolOf,
}: {
    value: LineItemDiscountType;
    onChange: (type: LineItemDiscountType) => void;
    symbolOf: (type: LineItemDiscountType) => string;
}) {
    const [field, setField] = useState<HTMLElement | null>(null);
    const [fieldWidth, setFieldWidth] = useState(0);
    const [openUp, setOpenUp] = useState(false);
    return (
        <Select
            variant="standard"
            disableUnderline
            value={value}
            onOpen={(e) => {
                const trigger = e.currentTarget as HTMLElement | null;
                const root = trigger?.closest<HTMLElement>('.MuiTextField-root') ?? trigger;
                if (root) {
                    const rect = root.getBoundingClientRect();
                    setOpenUp(window.innerHeight - rect.bottom < DISCOUNT_MENU_HEIGHT && rect.top > window.innerHeight - rect.bottom);
                    setFieldWidth(rect.width);
                }
                setField(root);
            }}
            onChange={(e) => onChange(e.target.value as LineItemDiscountType)}
            renderValue={(type) => symbolOf(type)}
            inputProps={{ 'aria-label': `${LABELS.discount} type` }}
            sx={discountTypeSelectSx}
            MenuProps={{
                ...(field ? { anchorEl: field } : {}),
                anchorOrigin: { vertical: openUp ? 'top' : 'bottom', horizontal: 'right' },
                transformOrigin: { vertical: openUp ? 'bottom' : 'top', horizontal: 'right' },
                slotProps: {
                    paper: {
                        sx: {
                            minWidth: fieldWidth ? `${fieldWidth}px !important` : undefined,
                            maxWidth: 'calc(100vw - 32px)',
                            [openUp ? 'mb' : 'mt']: 0.5,
                        },
                    },
                },
            }}
        >
            {LINE_ITEM_DISCOUNT_TYPES.map((type) => (
                <MenuItem key={type} value={type}>
                    {LINE_ITEM_DISCOUNT_TYPE_LABELS[type]} ({symbolOf(type)})
                </MenuItem>
            ))}
        </Select>
    );
}

/** Room the Percentage / Amount menu needs below the field before it opens upwards instead (two items + padding). */
const DISCOUNT_MENU_HEIGHT = 112;

const removeButtonSx = {
    ...actionButtonSx,
    '&:hover': {
        color: 'var(--mui-palette-error-main)',
        backgroundColor: 'var(--mui-palette-error-soft)',
        borderColor: 'var(--mui-palette-error-softBorder)',
    },
} as const;

const SummaryRow = ({ label, value, color, strong, field }: { label: React.ReactNode; value: string; color?: string; strong?: boolean; field?: string }) => (
    <Box data-field={field} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, minHeight: 28 }}>
        <Typography component="div" sx={{ fontSize: '0.8rem', fontWeight: strong ? 700 : 400, color: strong ? 'var(--crm-slate-700)' : 'var(--mui-palette-text-secondary)', minWidth: 0 }}>
            {label}
        </Typography>
        <Typography sx={{ fontSize: '0.85rem', fontWeight: strong ? 700 : 600, color: color ?? 'var(--mui-palette-text-primary)', whiteSpace: 'nowrap' }}>{value}</Typography>
    </Box>
);

type CurrencyOptionsStatus = 'loading' | 'error' | 'ready';

/**
 * Where the Currency dropdown's options stand (CRM-375). Loading only while a request is actually running, so a
 * failed, paused (offline) or not-yet-started request never leaves the dropdown on "Loading currencies…"; a list
 * already loaded (this visit, or this browser's saved copy) stays in use when a later request fails.
 */
function currencyOptionsStatus(query: ReturnType<typeof useQuotationCurrencies>): CurrencyOptionsStatus {
    if (query.data) return 'ready';
    if (query.fetchStatus === 'fetching') return 'loading';
    return query.isError || query.fetchStatus === 'paused' ? 'error' : 'ready';
}

/** Where the starting rate of a currency comes from, for the Exchange Rate's hint. */
function rateOriginText(option: QuotationCurrency): string {
    if (option.rateOrigin === 'fixed') return 'the fixed rate set in Admin › Company Formats › Currencies';
    if (!option.rateOrigin) return '';
    return `${RATE_SOURCE_LABELS[option.rateOrigin]}${option.rateDate ? `, ${fmtDay(option.rateDate)}` : ''}`;
}

/**
 * The quotation's Currency and, for any currency but INR, its Exchange Rate (CRM-291): rupees for one unit, starting
 * at the latest rate (Admin › Company Formats › Currencies: a fixed rate, else the fetched one) and editable here only. `onChange` gets
 * the currency and a valid rate (null while the typed rate isn't one yet).
 */
function CurrencyFields({
    code,
    exchangeRate,
    exchangeRateError,
    options,
    optionsStatus,
    onRetry,
    onChange,
    sx,
}: {
    code: string;
    exchangeRate: number | null;
    exchangeRateError?: string;
    options: QuotationCurrency[] | undefined;
    /** `loading` only while a request runs; `error` when it failed (or the browser is offline) with no list to show. */
    optionsStatus: CurrencyOptionsStatus;
    onRetry: () => void;
    onChange: (code: string, rate: number | null) => void;
    sx?: SxProps<Theme>;
}) {
    // The currency a quotation was saved in stays offered after an admin takes it off the dropdown.
    const choices = useMemo(() => {
        const list = options ?? [];
        return list.some((o) => o.code === code) ? list : [...list, { code, name: findCurrency(code)?.name ?? code, symbol: '', rate: null, rateOrigin: null, rateDate: null }];
    }, [options, code]);
    const latest = choices.find((o) => o.code === code);
    const foreign = !chargesGst(code);

    // The typed text, so "84." can be typed; it follows the rate while the field isn't being typed in.
    const [text, setText] = useState(exchangeRate === null ? '' : String(exchangeRate));
    const [typing, setTyping] = useState(false);
    const [shownRate, setShownRate] = useState(exchangeRate);
    if (!typing && shownRate !== exchangeRate) {
        setShownRate(exchangeRate);
        setText(exchangeRate === null ? '' : String(exchangeRate));
    }
    const typeRate = (typed: string) => {
        setText(typed);
        const rate = typed.trim() === '' ? null : Number(typed);
        onChange(code, rate !== null && Number.isFinite(rate) && exchangeRateIssue(rate, code) === null ? rate : null);
    };
    const useLatest = latest?.rate !== null && latest?.rate !== undefined && latest.rate !== exchangeRate;

    return (
        <Box sx={[{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', columnGap: 2 }, ...(Array.isArray(sx) ? sx : [sx])]}>
            <FormField name="currency" label="Currency" size="sm" hint="Currency of this quotation">
                <FormControl size="small" fullWidth sx={fieldSx}>
                    <Select
                        inputProps={{ 'aria-label': 'Currency' }}
                        value={code}
                        renderValue={currencyLabel}
                        onChange={(e) => {
                            const next = e.target.value;
                            if (next === code) return;
                            onChange(next, choices.find((o) => o.code === next)?.rate ?? null);
                        }}
                    >
                        {choices.map((option) => (
                            <MenuItem key={option.code} value={option.code}>
                                {currencyLabel(option.code)}
                            </MenuItem>
                        ))}
                        {optionsStatus === 'loading' && (
                            <MenuItem disabled value="">
                                Loading currencies…
                            </MenuItem>
                        )}
                        {optionsStatus === 'error' && (
                            <MenuItem disabled value="">
                                The other currencies could not be loaded.
                            </MenuItem>
                        )}
                    </Select>
                </FormControl>
                {optionsStatus === 'error' && (
                    <FormHelperText error component="div">
                        The currencies could not be loaded.{' '}
                        <Link component="button" type="button" onClick={onRetry} sx={{ fontSize: 'inherit', verticalAlign: 'baseline', color: 'var(--crm-text-blue-700)', '&:hover': { color: 'var(--crm-text-blue-600)' } }}>
                            Retry
                        </Link>
                    </FormHelperText>
                )}
            </FormField>
            {foreign && (
                <FormField name="exchangeRate" label="Exchange Rate" size="sm" required hint={`Rupees for 1 ${code}. Changing it converts the amounts below.`}>
                    <TextField
                        size="small"
                        type="number"
                        fullWidth
                        value={text}
                        placeholder="0.00"
                        onFocus={() => setTyping(true)}
                        onBlur={() => setTyping(false)}
                        onChange={(e) => typeRate(e.target.value)}
                        error={Boolean(exchangeRateError)}
                        slotProps={{
                            htmlInput: { min: 0, step: 'any', 'data-numeric': true, 'aria-label': `Exchange Rate (rupees for 1 ${code})` },
                            input: { startAdornment: <InputAdornment position="start">1 {code} = ₹</InputAdornment> },
                        }}
                        sx={fieldSx}
                    />
                    {exchangeRateError ? (
                        <FormHelperText error>{exchangeRateError}</FormHelperText>
                    ) : (
                        latest && (
                            <Typography component="div" sx={{ mt: 0.5, fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)', maxWidth: 360 }}>
                                {latest.rate === null ? (
                                    `No rate for ${code} is available yet. Type it in.`
                                ) : useLatest ? (
                                    <>
                                        Latest: {fmtNumber(latest.rate, { minDecimals: 2, maxDecimals: rateDecimals(latest.rate) })} ({rateOriginText(latest)}).{' '}
                                        <Link component="button" type="button" onClick={() => onChange(code, latest.rate)} sx={{ fontSize: 'inherit', color: 'var(--crm-text-blue-700)', '&:hover': { color: 'var(--crm-text-blue-600)' } }}>
                                            Use it
                                        </Link>
                                    </>
                                ) : (
                                    `Latest rate, from ${rateOriginText(latest)}.`
                                )}
                                {latest.rateOrigin === 'openErApi' && (
                                    <>
                                        {' '}
                                        <Link href={RATE_SOURCE_INFO.openErApi.href} target="_blank" rel="noopener noreferrer" sx={{ fontSize: 'inherit', color: 'var(--crm-text-blue-700)', '&:hover': { color: 'var(--crm-text-blue-600)' } }}>
                                            Rates By Exchange Rate API
                                        </Link>
                                    </>
                                )}
                            </Typography>
                        )
                    )}
                </FormField>
            )}
        </Box>
    );
}

// ══════════════════════════════════════════════════════════════════════
// COMPONENT A: CrmLineItemsEditor (Pure Controlled UI — Zero RHF Hooks)
// ══════════════════════════════════════════════════════════════════════
export function CrmLineItemsEditor({
    value,
    onChange,
    error,
    lineErrors,
    withCurrency = false,
    exchangeRateError,
    gstType: liveGstType,
    productCategories,
    onReleaseProductCategories,
    productCategoryHint,
    locked = false,
    lockedHint,
    tallySerial,
}: CrmLineItemsEditorProps) {
    const queryClient = useQueryClient();
    const isView = useFormMode().mode === 'view';
    const editable = !isView && !locked;
    // Amounts are formatted while rendering: re-render when the company formats change.
    useDisplayFormats();
    const currency = withCurrency ? value.currency || DEFAULT_CURRENCY : undefined;
    const currencyCode = currencyCodeOf(currency);
    const symbol = currencySymbolOf(currency);
    const money = (n: number | undefined) => fmtMoney(n ?? 0, { minDecimals: 0, maxDecimals: 2, currencyCode });
    // Only rupee amounts carry GST (CRM-291): a quotation in another currency has no GST column, rows or split.
    const gstApplies = chargesGst(currency);
    const exchangeRate = gstApplies ? 1 : (value.exchangeRate ?? null);
    const validRate = (rate: number | null | undefined): rate is number => typeof rate === 'number' && exchangeRateIssue(rate, currencyCode) === null;
    // The rate the amounts on screen are in (rupees for one unit): it moves only with a valid rate, so a rate being
    // typed converts nothing until it is a number. Null for an older quotation saved without one, until it gets one.
    const appliedRate = useRef<number | null>(gstApplies ? 1 : validRate(value.exchangeRate) ? value.exchangeRate : null);
    /** The rate the amounts are in, taking up a rate the form filled in for an older quotation (event handlers only). */
    const currentRate = (): number | null => {
        if (appliedRate.current === null && validRate(exchangeRate)) appliedRate.current = exchangeRate;
        return appliedRate.current;
    };
    // The rupee values behind converted amounts (exact round trips), and the GST each line had before leaving INR.
    const conversion = useRef(emptyConversionMemo());
    const gstBeforeConversion = useRef(new Map<string, string>());
    // Locked line items keep the Currency editable (CRM-375), so the options are fetched whenever the form isn't a view.
    const currencies = useQuotationCurrencies(withCurrency && !isView);

    // One empty line is always there: with no saved lines it is a stand-in that becomes real on the first edit
    // (so opening a form doesn't count as a change).
    const [standIn] = useState(newLineItem);
    const saved = Array.isArray(value.lineItems) ? value.lineItems : [];
    const lines = saved.length > 0 ? saved : [standIn];
    const lumpSumDiscount = value.lumpSumDiscount || 0;
    const roundOff = toRoundOff(value.roundOff);
    // The live split once the company and customer states are known; until then the one the record was saved with.
    // None outside INR.
    const liveGst = gstApplies ? liveGstType : null;
    const gstType = liveGst !== undefined ? liveGst : toGstType(value.gstType);
    const summary = lineItemSummary(saved, { lumpSumDiscount, roundOff, gstType });

    const taxOptions = useDropdownOptions(LINE_ITEM_TAX_RATE_CATEGORY, LINE_ITEM_TAX_RATES, 'products');
    const taxLabel = useDropdownOptionLabel(LINE_ITEM_TAX_RATE_CATEGORY);

    // ── Product Catalog ───────────────────────────────────────────────────────────
    // Only the products on the lines (any status), for their Rate / GST locks (CRM-153: no catalog download).
    const { products: lineProducts, isFetching: lineProductsLoading } = useLineProducts(lines, editable);
    // Products picked in this form: known at once, before the next answer above.
    const [pickedProducts, setPickedProducts] = useState<ReadonlyMap<string, CatalogProduct>>(() => new Map());
    const productById = useMemo(() => {
        const map = new Map<string, CatalogProduct>(lineProducts.map((p) => [p.id, p]));
        for (const [id, p] of pickedProducts) if (!map.has(id)) map.set(id, p);
        return map;
    }, [lineProducts, pickedProducts]);
    const productOf = (item: LineItem) => (item.productId ? productById.get(item.productId) : undefined);
    // The Product Catalog decides the line's Tally Serial No (CRM-537 / CRM-445 / CRM-443): shown for a product with
    // Show Tally Serial No = Yes (a line that already holds one keeps showing it), required when its Tally Serial
    // Required is Yes too, several for Multiple Tally Serials.
    const serialShown = (item: LineItem) => productOf(item)?.showTallySerial === 'Yes';
    const serialRequired = (item: LineItem) => serialShown(item) && productOf(item)?.tallySerialRequired === 'Yes';
    const multipleSerials = (item: LineItem) => productOf(item)?.multipleTallySerials === 'Yes';
    const showSerial = (item: LineItem) => Boolean(tallySerial) && (serialShown(item) || Boolean(item.tallySerialNo?.trim()));
    const rateLocked = (item: LineItem) => catalogRate(productOf(item)) > 0;
    const taxLocked = (item: LineItem) => Boolean(catalogTaxRate(productOf(item)));
    // The Description still holds the text its product filled in (not typed over): it goes with the product.
    const descriptionFromProduct = (item: LineItem) => {
        const filled = productOf(item)?.description;
        return Boolean(autofillText(filled)) && sameAutofillValue(item.description, filled);
    };
    /**
     * The product leaves the line (its ×, or a name typed over it): what it filled in goes with it (CRM-553, CRM-568,
     * .claude/rules/picker-autofill.md). The Description while it still holds the product's text, and the Rate and GST,
     * which stay locked to the catalog's while the product is on the line. A Description the user wrote or edited stays.
     */
    const withoutProductFills = (item: LineItem): Partial<LineItem> => ({
        productId: '',
        ...(descriptionFromProduct(item) ? { description: '' } : {}),
        ...(rateLocked(item) ? { rate: 0 } : {}),
        ...(taxLocked(item) && gstApplies ? { taxRate: '' } : {}),
    });
    // A linked product whose catalog values are still on their way: Rate and GST wait read-only (no flash of an
    // editable field that then locks).
    const lockPending = (item: LineItem) => Boolean(item.productId) && !productById.has(item.productId!) && lineProductsLoading;
    // Line whose Product Catalog popup is open.
    const [catalogLine, setCatalogLine] = useState<string | null>(null);

    // ── Writes: lines and the totals always change together ───────────────────────
    const writeTotals = (items: readonly LineItem[], options: { lumpSum: number; roundOff: boolean; gstType: GstType | null }) => {
        const next = lineItemSummary(items, { lumpSumDiscount: options.lumpSum, roundOff: options.roundOff, gstType: options.gstType });
        for (const key of WRITTEN_TOTALS) onChange(key, next[key]);
        onChange('gstType', options.gstType);
    };
    /** Lines of a quotation outside INR are saved with 0% GST (`withGst` false), as the API does. */
    const commit = (items: LineItem[], changes: Partial<{ lumpSum: number; roundOff: boolean; gstType: GstType | null; withGst: boolean }> = {}) => {
        const { withGst = gstApplies, ...options } = changes;
        const next = withGst ? items : items.map((item) => (item.taxRate === NO_GST_RATE ? item : { ...item, taxRate: NO_GST_RATE }));
        onChange('lineItems', next);
        writeTotals(next, { lumpSum: lumpSumDiscount, roundOff, gstType: withGst ? gstType : null, ...options });
    };

    // The customer's or the company's state changed the GST split (or the totals were never worked out with it):
    // bring the stored totals up to date. Nothing is written while they already match, so opening a form stays clean.
    const stale =
        liveGst !== undefined &&
        saved.length > 0 &&
        (toGstType(value.gstType) !== liveGst || WRITTEN_TOTALS.some((key) => value[key] !== undefined && Math.abs(Number(value[key]) - summary[key]) >= 0.005));
    useEffect(() => {
        if (stale) writeTotals(saved, { lumpSum: lumpSumDiscount, roundOff, gstType });
        // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the totals go stale, with the current values
    }, [stale]);

    const updateLine = (id: string, updates: Partial<LineItem>) =>
        commit(lines.map((item) => (item.id === id ? computeLineItem({ ...item, ...updates }) : item)));
    const addLine = () => commit([...lines, newLineItem()]);

    /**
     * A new Currency or Exchange Rate (CRM-291): the amounts already entered are converted (`rate` null: not a valid
     * rate yet, nothing converts), and leaving INR takes the lines' GST off (coming back puts it back).
     */
    const changeCurrency = (code: string, rate: number | null) => {
        const withGst = chargesGst(code);
        const nextRate = withGst ? 1 : rate;
        let items = saved;
        let lumpSum = lumpSumDiscount;
        const from = currentRate();
        if (nextRate !== null && from !== null && from !== nextRate) {
            const converted = convertAmounts(saved, lumpSumDiscount, from, nextRate, conversion.current, computeLineItem);
            items = converted.lines;
            lumpSum = converted.lumpSum;
            conversion.current = converted.memo;
        }
        if (nextRate !== null) appliedRate.current = nextRate;
        if (!withGst && gstApplies) {
            for (const item of items) gstBeforeConversion.current.set(item.id, item.taxRate);
        } else if (withGst && !gstApplies) {
            items = items.map((item) => ({ ...item, taxRate: gstBeforeConversion.current.get(item.id) || catalogTaxRate(productOf(item)) }));
        }
        onChange('currency', code);
        onChange('exchangeRate', nextRate);
        if (lumpSum !== lumpSumDiscount) onChange('lumpSumDiscount', lumpSum);
        if (saved.length > 0 || lumpSum !== lumpSumDiscount) {
            commit(items, { lumpSum, withGst, gstType: withGst ? (liveGstType !== undefined ? liveGstType : toGstType(value.gstType)) : null });
        }
    };
    /**
     * CRM-177: the categories this change of the lines left without a line go from Product Category (the last one
     * too). Products whose details haven't arrived yet are looked up first; `added` is a product just picked.
     */
    const releaseCategories = (before: readonly LineItem[], after: readonly LineItem[], added?: CatalogProduct) => {
        if (!productCategories || !onReleaseProductCategories) return;
        const ids = lineProductIdsOf([...before, ...after]);
        if (ids.length === 0) return;
        const known = new Map<string, string | null>();
        for (const id of ids) {
            const product = id === added?.id ? added : productById.get(id);
            if (product) known.set(id, product.productCategory ?? null);
        }
        const release = () => {
            const lost = orphanedCategories(before, after, (productId) => known.get(productId));
            if (lost.length > 0) onReleaseProductCategories(lost);
        };
        const missing = ids.filter((id) => !known.has(id));
        if (missing.length === 0) return release();
        void queryClient
            .fetchQuery({
                queryKey: [...queryKeys.products.lists(), 'lookup-ids', missing] as const,
                queryFn: ({ signal }) => recordLookupService.products({ ids: missing, limit: 100 }, signal),
                staleTime: 30 * 1000,
            })
            .then((found) => {
                for (const product of found) known.set(product.id, product.productCategory ?? null);
            })
            .catch(() => undefined)
            .then(release);
    };
    const removeLine = (id: string) => {
        const remaining = lines.filter((item) => item.id !== id);
        commit(remaining);
        releaseCategories(lines, remaining);
    };
    /** A typed Discount: a percentage stays within 0–100, an amount within the line's Gross Amount. */
    const changeDiscount = (item: LineItem, typed: number) => {
        const max = item.discountType === 'amount' ? item.grossAmount : 100;
        updateLine(item.id, { discount: Math.min(max, Math.max(0, typed)) });
    };
    /** Switching Percentage ⇄ Amount keeps the discount the line already had (12.5% of 8,000 ⇄ 1,000). */
    const changeDiscountType = (item: LineItem, discountType: LineItemDiscountType) => {
        if (discountType === item.discountType) return;
        const discount =
            discountType === 'amount' ? item.discountAmount : item.grossAmount > 0 ? roundMoney((item.discountAmount / item.grossAmount) * 100) : 0;
        updateLine(item.id, { discountType, discount });
    };

    const canReorder = editable && lines.length > 1;
    const { orderedItems, getRowDragProps } = useDragReorder<LineItem>({
        items: lines,
        canDrag: canReorder,
        onReorder: (ids) => {
            const byId = new Map(lines.map((item) => [item.id, item]));
            const next = ids.map((id) => byId.get(id)).filter((item): item is LineItem => Boolean(item));
            if (next.length === lines.length) commit(next);
        },
    });

    /**
     * Fills the line from a catalog product: name, Rate (MRP), GST (Tax Rate) and the description when it is empty or
     * still the previous product's.
     */
    const selectProduct = (id: string, product: CatalogProduct) => {
        const line = lines.find((item) => item.id === id);
        if (!line) return;
        setPickedProducts((known) => (known.get(product.id) === product ? known : new Map(known).set(product.id, product)));
        const previous = productOf(line);
        const mrp = catalogRate(product);
        const taxRate = catalogTaxRate(product);
        // The MRP is in rupees: in another currency it is converted at the quotation's rate (as the API prices it).
        const applied = currentRate();
        const rate = mrp > 0 && applied !== null && applied !== 1 ? rateFromRupees(line, mrp, applied, conversion.current) : mrp;
        const updates: Partial<LineItem> = {
            productId: product.id,
            productName: product.productName,
            // A product without an MRP takes a typed Rate: keep one typed before, not the previous product's MRP.
            rate: rate > 0 ? rate : catalogRate(previous) > 0 ? 0 : line.rate,
            taxRate: gstApplies ? taxRate || (catalogTaxRate(previous) ? '' : line.taxRate) : NO_GST_RATE,
            ...(line.description?.trim() && !descriptionFromProduct(line) ? {} : { description: product.description || '' }),
        };
        updateLine(id, updates);
        // A product of another category in place of the line's last product of a category: that category goes.
        if (line.productId && line.productId !== product.id) {
            releaseCategories(lines, lines.map((item) => (item.id === id ? { ...item, ...updates } : item)), product);
        }
    };

    /**
     * A typed name: a catalog product's exact name fills the line from it; anything else is a typed product. `match`
     * is the active product of that name (case-insensitive) among the suggestions, when there is one.
     */
    const changeProductName = (id: string, name: string, match: CatalogProduct | undefined) => {
        if (match && name === match.productName) selectProduct(id, match);
        else {
            const line = lines.find((item) => item.id === id);
            updateLine(id, { ...(line?.productId ? withoutProductFills(line) : { productId: '' }), productName: name });
        }
    };

    const clearProduct = (id: string) => {
        const line = lines.find((item) => item.id === id);
        if (!line) return;
        const updates: Partial<LineItem> = { ...withoutProductFills(line), productName: '' };
        updateLine(id, updates);
        // The Product field's × takes the product off the line: its category goes when no other line has it.
        releaseCategories(lines, lines.map((item) => (item.id === id ? { ...item, ...updates } : item)));
    };

    /** A typed Lump Sum Discount: within 0 and the Total Taxable Amount. */
    const changeLumpSum = (typed: number) => {
        const lumpSum = roundMoney(Math.min(summary.subtotal, Math.max(0, typed)));
        onChange('lumpSumDiscount', lumpSum);
        commit(saved, { lumpSum });
    };
    const changeRoundOff = (next: boolean) => {
        onChange('roundOff', next);
        commit(saved, { roundOff: next });
    };
    const lumpSumTooLarge = lumpSumDiscount > summary.subtotal;
    const taxLines = gstApplies ? summaryTaxLines(summary.taxes, gstType).map((line) => ({ ...line, id: line.key })) : [];

    const currencyField = withCurrency && (
        <CurrencyFields
            code={currencyCode}
            exchangeRate={exchangeRate}
            exchangeRateError={exchangeRateError}
            options={currencies.data?.currencies}
            optionsStatus={currencyOptionsStatus(currencies)}
            onRetry={() => void currencies.refetch()}
            onChange={changeCurrency}
            sx={locked ? undefined : { mb: 3 }}
        />
    );

    if (isView) return <CrmLineItemsReadOnly value={value} withCurrency={withCurrency} gstType={gstType} />;
    if (locked) {
        return (
            <>
                <Box sx={{ px: { xs: 2, md: 3 }, pt: { xs: 2, md: 3 }, display: 'flex', flexDirection: 'column', gap: 2 }}>
                    {error && <Alert severity="error">{error}</Alert>}
                    {lockedHint && (
                        <Alert severity="info" icon={<LockOutlinedIcon fontSize="inherit" />}>
                            {lockedHint}
                        </Alert>
                    )}
                </Box>
                <CrmLineItemsReadOnly value={value} withCurrency={withCurrency} gstType={gstType} currencyField={currencyField || undefined} />
            </>
        );
    }

    const showActions = lines.length > 1;
    const gridTemplateColumns = [showActions ? GRIP_COLUMN : '', columnsFor(gstApplies), showActions ? ACTION_COLUMN : ''].filter(Boolean).join(' ');
    const linesMinWidth = (showActions ? 1120 : 1000) - (gstApplies ? 0 : GST_COLUMN_ROOM);
    const amountHeading = (label: string) => `${label} (${symbol})`;
    const discountTypeSymbol = (type: LineItemDiscountType) => (type === 'amount' ? symbol : '%');

    return (
        <Box sx={{ p: { xs: 2, md: 3 } }}>
            <ProductLookupModal
                open={catalogLine !== null}
                productCategories={productCategories}
                productCategoryHint={productCategoryHint}
                onClose={() => setCatalogLine(null)}
                selectedValue={catalogLine !== null ? lines.find((item) => item.id === catalogLine)?.productName : undefined}
                onSelect={(product) => {
                    if (catalogLine !== null) selectProduct(catalogLine, product);
                    setCatalogLine(null);
                }}
            />
            {error && (
                <Alert severity="error" sx={{ mb: 3 }}>
                    {error}
                </Alert>
            )}
            {productCategories && (
                <Alert severity={productCategories.length ? 'info' : 'warning'} sx={{ mb: 3 }}>
                    {productCategories.length
                        ? `Products come from the selected Product Category: ${productCategories.join(', ')}. ${productCategoryHint ?? 'To add a product of another category, add it to Product Category on the Basic tab first.'}`
                        : 'Select a Product Category on the Basic tab to add its products.'}
                </Alert>
            )}

            {currencyField}

            {/* ════════════ LINE ITEMS ════════════ */}
            <Paper
                variant="outlined"
                sx={{
                    p: { xs: 1.5, sm: 2.5 },
                    borderRadius: '8px',
                    backgroundColor: 'var(--mui-palette-background-paper)',
                    border: '1px solid var(--mui-palette-border-strong)',
                    mb: 4,
                    minWidth: 0,
                }}
            >
                <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, mb: 2 }}>
                    <Typography sx={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--mui-palette-text-primary)' }}>Line Items</Typography>
                    {showActions && (
                        <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-muted)' }}>Drag a line by its grip, or use the arrows, to reorder</Typography>
                    )}
                </Box>

                {/* The lines scroll sideways inside this box on narrow screens, never the page. */}
                <Box sx={{ overflowX: 'auto', mb: 2 }}>
                    <Box sx={{ minWidth: linesMinWidth }}>
                        <Box
                            sx={{
                                display: 'grid',
                                gridTemplateColumns,
                                gap: 1.5,
                                px: 1.5,
                                py: 1,
                                backgroundColor: 'var(--mui-palette-background-hover)',
                                borderRadius: '6px 6px 0 0',
                                border: '1px solid var(--mui-palette-border-main)',
                                borderBottom: 'none',
                                fontSize: '0.74rem',
                                fontWeight: 700,
                                color: 'var(--crm-slate-600)',
                            }}
                        >
                            {showActions && <Box />}
                            <Box sx={headCellSx}>
                                {LABELS.quantity}
                                {requiredMark}
                            </Box>
                            <Box sx={headCellSx}>
                                {LABELS.productName}
                                {requiredMark}
                            </Box>
                            <Box sx={headCellSx}>
                                {amountHeading(LABELS.rate)}
                                {requiredMark}
                            </Box>
                            <Box sx={headCellSx}>{amountHeading(LABELS.grossAmount)}</Box>
                            <Box sx={headCellSx}>{LABELS.discount}</Box>
                            {gstApplies && (
                                <Box sx={headCellSx}>
                                    {LABELS.taxRate}
                                    {requiredMark}
                                </Box>
                            )}
                            <Box sx={headCellSx}>{amountHeading(LABELS.taxableAmount)}</Box>
                            {showActions && <Box sx={{ ...headCellSx, justifyContent: 'center' }}>Action</Box>}
                        </Box>

                        {orderedItems.map((item, idx) => {
                            const index = lines.findIndex((line) => line.id === item.id);
                            const errs = lineErrors?.[index] ?? {};
                            const lockedRate = rateLocked(item);
                            const lockedTax = taxLocked(item);
                            const pendingLock = lockPending(item);
                            const drag = getRowDragProps(item);
                            const taxChoices = item.taxRate && !taxOptions.includes(item.taxRate) ? [...taxOptions, item.taxRate] : taxOptions;
                            // A line saved before CRM-173 (or whose product changed category since) outside the selected categories.
                            const lineCategory = productOf(item)?.productCategory;
                            const offCategory = Boolean(productCategories && item.productId && productById.has(item.productId) && !hasCategory(productCategories, lineCategory));
                            return (
                                <Box
                                    key={item.id}
                                    ref={drag.ref}
                                    data-line-item={item.id}
                                    sx={{
                                        border: '1px solid var(--mui-palette-border-main)',
                                        borderTop: idx > 0 ? 'none' : '1px solid var(--mui-palette-border-main)',
                                        borderRadius: idx === orderedItems.length - 1 ? '0 0 6px 6px' : 0,
                                        p: 1.5,
                                        backgroundColor: 'var(--mui-palette-background-paper)',
                                    }}
                                >
                                    <Box sx={{ display: 'grid', gridTemplateColumns, gap: 1.5, alignItems: 'start', mb: 1.5 }}>
                                        {showActions && (
                                            <Tooltip title="Drag to reorder">
                                                <Box
                                                    onPointerDown={drag.onPointerDown}
                                                    aria-label={`Drag line ${idx + 1} to reorder`}
                                                    sx={{
                                                        height: 40,
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        borderRadius: '6px',
                                                        color: 'var(--mui-palette-text-muted)',
                                                        cursor: 'grab',
                                                        // The grip alone starts a touch drag; a swipe anywhere else still scrolls.
                                                        touchAction: 'none',
                                                        '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' },
                                                    }}
                                                >
                                                    <DragIndicatorIcon sx={{ fontSize: 20 }} />
                                                </Box>
                                            </Tooltip>
                                        )}

                                        {/* Quantity */}
                                        <Box data-field={`lineItems.${index}.quantity`} sx={{ minWidth: 0 }}>
                                            <TextField
                                                size="small"
                                                type="number"
                                                fullWidth
                                                value={item.quantity}
                                                onChange={(e) => updateLine(item.id, { quantity: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                                                error={Boolean(errs.quantity)}
                                                slotProps={{ htmlInput: { min: 1, 'aria-label': LABELS.quantity } }}
                                                sx={fieldSx}
                                            />
                                            {errs.quantity && <FormHelperText error>{errs.quantity}</FormHelperText>}
                                        </Box>

                                        {/* Product: type a name or pick from the Product Catalog popup */}
                                        <Box data-field={`lineItems.${index}.productName`} sx={{ minWidth: 0, ...(errs.productName ? errorOutlineSx : {}) }}>
                                            <ProductNameInput
                                                value={item.productName || ''}
                                                productId={item.productId}
                                                onChange={(name, match) => changeProductName(item.id, name, match)}
                                                onExactMatch={(product) => selectProduct(item.id, product)}
                                                onLookupClick={() => setCatalogLine(item.id)}
                                                onClear={() => clearProduct(item.id)}
                                                productCategories={productCategories}
                                            />
                                            {errs.productName ? (
                                                <FormHelperText error>{errs.productName}</FormHelperText>
                                            ) : offCategory ? (
                                                <FormHelperText sx={{ color: 'var(--mui-palette-text-muted)' }}>
                                                    {lineCategory ? `Product Category ${lineCategory} isn't selected` : 'This product has no Product Category'}
                                                </FormHelperText>
                                            ) : null}
                                        </Box>

                                        {/* Rate: the product's MRP (locked), or typed for a product without one */}
                                        <Box data-field={`lineItems.${index}.rate`} sx={{ minWidth: 0 }}>
                                            <Tooltip title={lockedRate ? 'Rate is the product’s MRP in the Product Catalog' : ''} placement="top">
                                                <TextField
                                                    size="small"
                                                    type={lockedRate ? 'text' : 'number'}
                                                    fullWidth
                                                    value={lockedRate ? fmtNumber(item.rate, { maxDecimals: 2 }) : item.rate === 0 ? '' : item.rate}
                                                    placeholder="0"
                                                    onChange={(e) => {
                                                        if (lockedRate || pendingLock) return;
                                                        updateLine(item.id, { rate: Math.max(0, parseFloat(e.target.value) || 0) });
                                                    }}
                                                    error={Boolean(errs.rate)}
                                                    slotProps={{
                                                        htmlInput: { min: 0, step: 'any', readOnly: lockedRate || pendingLock, 'data-numeric': true, 'aria-label': LABELS.rate },
                                                        input: lockedRate
                                                            ? {
                                                                  startAdornment: (
                                                                      <LockAdornment position="start" size={14} />
                                                                  ),
                                                              }
                                                            : undefined,
                                                    }}
                                                    sx={lockedRate ? lockedSx : fieldSx}
                                                />
                                            </Tooltip>
                                            {errs.rate && <FormHelperText error>{errs.rate}</FormHelperText>}
                                        </Box>

                                        {/* Gross Amount = Quantity × Rate */}
                                        <TextField
                                            size="small"
                                            fullWidth
                                            value={fmtNumber(item.grossAmount, { maxDecimals: 2 })}
                                            slotProps={{ htmlInput: { readOnly: true, tabIndex: -1, 'data-numeric': true, 'aria-label': LABELS.grossAmount } }}
                                            sx={computedSx()}
                                        />

                                        {/* Discount: a Percentage of the Gross Amount or an Amount off the line, picked beside it */}
                                        <Box data-field={`lineItems.${index}.discount`} sx={{ minWidth: 0 }}>
                                            <TextField
                                                size="small"
                                                type="number"
                                                fullWidth
                                                value={item.discount === 0 ? '' : item.discount}
                                                placeholder="0"
                                                onChange={(e) => changeDiscount(item, parseFloat(e.target.value) || 0)}
                                                error={Boolean(errs.discount)}
                                                slotProps={{
                                                    htmlInput: {
                                                        min: 0,
                                                        max: item.discountType === 'amount' ? item.grossAmount : 100,
                                                        step: 'any',
                                                        'aria-label': `${LABELS.discount} (${discountTypeSymbol(item.discountType)})`,
                                                    },
                                                    input: {
                                                        endAdornment: (
                                                            <InputAdornment position="end" sx={{ ml: 0.5 }}>
                                                                <DiscountTypeSelect
                                                                    value={item.discountType ?? 'percentage'}
                                                                    onChange={(type) => changeDiscountType(item, type)}
                                                                    symbolOf={discountTypeSymbol}
                                                                />
                                                            </InputAdornment>
                                                        ),
                                                    },
                                                }}
                                                sx={fieldSx}
                                            />
                                            {errs.discount ? (
                                                <FormHelperText error>{errs.discount}</FormHelperText>
                                            ) : item.discountType === 'percentage' && item.discountAmount > 0 ? (
                                                <FormHelperText sx={{ color: 'var(--mui-palette-error-main)', whiteSpace: 'nowrap' }}>− {money(item.discountAmount)}</FormHelperText>
                                            ) : null}
                                        </Box>

                                        {/* GST: the Product Catalog's Tax Rate options; set by the product when it has one. None outside INR. */}
                                        {gstApplies && (
                                        <Box data-field={`lineItems.${index}.taxRate`} sx={{ minWidth: 0 }}>
                                            <Tooltip title={lockedTax ? 'GST is the product’s Tax Rate in the Product Catalog' : ''} placement="top">
                                                <FormControl size="small" fullWidth error={Boolean(errs.taxRate)} sx={lockedTax ? lockedSx : fieldSx}>
                                                    <Select
                                                        value={item.taxRate}
                                                        displayEmpty
                                                        // GST % lines up on the right like the other numbers in the row.
                                                        sx={{ '& .MuiSelect-select': { textAlign: 'right' } }}
                                                        readOnly={lockedTax || pendingLock}
                                                        IconComponent={lockedTax ? () => <LockOutlinedIcon sx={{ fontSize: 14, mr: 1.25, color: 'var(--mui-palette-text-muted)' }} /> : undefined}
                                                        onChange={(e) => updateLine(item.id, { taxRate: e.target.value })}
                                                        renderValue={(selected) =>
                                                            selected ? taxLabel(selected) : <Box component="span" sx={{ color: 'var(--mui-palette-text-muted)' }}>Select</Box>
                                                        }
                                                        inputProps={{ 'aria-label': LABELS.taxRate }}
                                                    >
                                                        {taxChoices.map((rate) => (
                                                            <MenuItem key={rate} value={rate}>
                                                                {taxLabel(rate)}
                                                            </MenuItem>
                                                        ))}
                                                    </Select>
                                                </FormControl>
                                            </Tooltip>
                                            {errs.taxRate && <FormHelperText error>{errs.taxRate}</FormHelperText>}
                                        </Box>
                                        )}

                                        {/* Taxable Amount = Gross Amount − Discount */}
                                        <TextField
                                            size="small"
                                            fullWidth
                                            value={fmtNumber(item.taxableAmount, { maxDecimals: 2 })}
                                            slotProps={{ htmlInput: { readOnly: true, tabIndex: -1, 'data-numeric': true, 'aria-label': LABELS.taxableAmount } }}
                                            sx={computedSx(true)}
                                        />

                                        {showActions && (
                                            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 40 }}>
                                                <Tooltip title="Remove line">
                                                    <IconButton size="small" aria-label="Remove line" onClick={() => removeLine(item.id)} sx={removeButtonSx}>
                                                        <ClearIcon sx={{ fontSize: 16 }} />
                                                    </IconButton>
                                                </Tooltip>
                                            </Box>
                                        )}
                                    </Box>

                                    {/*
                                      * One row (CRM-444 / CRM-450): Description on the left, two units tall; Tally Serial No and Note stacked on
                                      * the right, one unit each, their top and bottom edges level with the Description's. Longer Description text
                                      * makes the Note taller with it. The serial shows only for a product whose Show Tally Serial No is Yes
                                      * (CRM-537), or a line that already holds one; without it Description and Note sit side by side.
                                      */}
                                    <Box
                                        sx={{
                                            display: 'grid',
                                            // One column on phones (Description, Serial, Note), side by side from tablets up.
                                            gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) minmax(0, 1fr)' },
                                            ...(showSerial(item) ? { gridTemplateRows: { sm: 'auto 1fr' } } : {}),
                                            gap: 2,
                                            rowGap: showSerial(item) ? 1 : 2,
                                            pt: 1,
                                            pl: showActions ? { xs: 0, sm: 5.5 } : 0,
                                            borderTop: '1px dashed var(--mui-palette-border-main)',
                                        }}
                                    >
                                        <Box
                                            data-field={`lineItems.${index}.description`}
                                            sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', gridRow: { sm: showSerial(item) ? 'span 2' : 'auto' } }}
                                        >
                                            <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', mb: 0.5 }}>{LABELS.description}</Typography>
                                            <LongTextInput
                                                label={LABELS.description}
                                                placeholder="Line item scope or package specifications..."
                                                value={item.description || ''}
                                                onChange={(value) => updateLine(item.id, { description: value })}
                                                error={errs.description}
                                                fillHeight
                                            />
                                        </Box>
                                        {tallySerial && showSerial(item) && (
                                            <Box data-field={`lineItems.${index}.tallySerialNo`} sx={{ minWidth: 0 }}>
                                                <TallySerialInput
                                                    value={item.tallySerialNo ?? ''}
                                                    onChange={(serial) => updateLine(item.id, { tallySerialNo: serial })}
                                                    organizationId={tallySerial.organizationId}
                                                    productId={item.productId}
                                                    required={serialRequired(item)}
                                                    multiple={multipleSerials(item)}
                                                    error={errs.tallySerialNo}
                                                />
                                            </Box>
                                        )}
                                        <Box data-field={`lineItems.${index}.note`} sx={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                                            <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', mb: 0.5 }}>{LABELS.note}</Typography>
                                            <LongTextInput
                                                label={LABELS.note}
                                                placeholder="Internal notes, discount justifications, or terms..."
                                                value={item.note || ''}
                                                onChange={(value) => updateLine(item.id, { note: value })}
                                                error={errs.note}
                                                // One unit beside the serial (CRM-444 / CRM-450), filling down to the Description's bottom edge.
                                                minRows={showSerial(item) ? 1 : undefined}
                                                fillHeight
                                            />
                                        </Box>
                                    </Box>
                                </Box>
                            );
                        })}
                    </Box>
                </Box>

                <Button
                    variant="contained"
                    startIcon={<AddIcon />}
                    onClick={addLine}
                    sx={{
                        backgroundColor: 'var(--crm-fill-blue-600)',
                        color: '#ffffff',
                        textTransform: 'none',
                        fontWeight: 700,
                        fontSize: '0.8rem',
                        px: 2.2,
                        py: 0.8,
                        borderRadius: '6px',
                        boxShadow: 'none',
                        '&:hover': { backgroundColor: 'var(--crm-fill-blue-700)', boxShadow: '0 4px 14px rgb(var(--crm-accent-rgb) / 0.28)' },
                    }}
                >
                    Add Product Line
                </Button>
            </Paper>

            {/* ════════════ SUMMARY BREAKDOWN ════════════ */}
            <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Paper
                    variant="outlined"
                    sx={{
                        p: { xs: 2, sm: 2.5 },
                        width: '100%',
                        maxWidth: { md: 560 },
                        minWidth: 0,
                        borderRadius: '8px',
                        border: '1.5px solid var(--mui-palette-primary-softBorder)',
                        backgroundColor: 'var(--mui-palette-background-subtle)',
                    }}
                >
                    <Typography sx={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--crm-text-blue-900)', mb: 2 }}>Summary Breakdown</Typography>
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.2 }}>
                        <SummaryRow label={TOTAL_LABELS.subtotal} value={money(summary.subtotal)} strong />

                        <Box data-field="lumpSumDiscount">
                            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
                                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>{TOTAL_LABELS.lumpSumDiscount}</Typography>
                                <TextField
                                    size="small"
                                    type="number"
                                    value={lumpSumDiscount === 0 ? '' : lumpSumDiscount}
                                    placeholder="0"
                                    onChange={(e) => changeLumpSum(parseFloat(e.target.value) || 0)}
                                    error={lumpSumTooLarge}
                                    sx={{ width: FIELD_SIZE_WIDTH.xs, maxWidth: '100%', ...fieldSx }}
                                    slotProps={{
                                        htmlInput: { min: 0, max: summary.subtotal, step: 'any', 'aria-label': TOTAL_LABELS.lumpSumDiscount },
                                        input: { startAdornment: <InputAdornment position="start">{symbol}</InputAdornment> },
                                    }}
                                />
                            </Box>
                            {lumpSumTooLarge && (
                                <FormHelperText error sx={{ textAlign: 'right' }}>
                                    Lump Sum Discount cannot exceed the {TOTAL_LABELS.subtotal} ({money(summary.subtotal)}).
                                </FormHelperText>
                            )}
                        </Box>

                        <SummaryRow label={TOTAL_LABELS.actualBeforeTax} value={money(summary.actualBeforeTax)} strong />

                        {!gstApplies ? null : taxLines.length > 0 ? (
                            taxLines.map((line) => <SummaryRow key={line.id} label={line.label} value={money(line.amount)} color="var(--crm-text-blue-600)" />)
                        ) : (
                            <SummaryRow label={`Add: ${gstType ? GST_TYPE_LABELS[gstType] : TOTAL_LABELS.totalTax}`} value={money(0)} color="var(--crm-text-blue-600)" />
                        )}

                        <SummaryRow
                            field="roundOff"
                            label={
                                <Box component="label" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, cursor: 'pointer', ml: -1 }}>
                                    <Checkbox
                                        size="small"
                                        checked={roundOff}
                                        onChange={(e) => changeRoundOff(e.target.checked)}
                                        slotProps={{ input: { 'aria-label': TOTAL_LABELS.roundOffAmount } }}
                                        sx={{ p: 0.75 }}
                                    />
                                    {TOTAL_LABELS.roundOffAmount}
                                </Box>
                            }
                            value={roundOffText(summary.roundOffAmount, money)}
                        />

                        <Divider sx={{ my: 0.5 }} />
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
                            <Typography sx={{ fontSize: '0.92rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>{TOTAL_LABELS.grandTotal}</Typography>
                            <Typography sx={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--crm-green-700)', whiteSpace: 'nowrap' }}>{money(summary.grandTotal)}</Typography>
                        </Box>
                    </Box>
                </Paper>
            </Box>
        </Box>
    );
}

// ══════════════════════════════════════════════════════════════════════
// COMPONENT B: RhfLineItemsConnected (Safe RHF Hook Caller)
// ══════════════════════════════════════════════════════════════════════

const messageOf = (value: unknown): string | undefined =>
    value && typeof value === 'object' && 'message' in value && typeof (value as { message?: unknown }).message === 'string'
        ? (value as { message: string }).message
        : undefined;

/** RHF's `errors.lineItems` as one message for the list and field messages per line. */
function splitLineItemErrors(errors: FieldErrors<CrmLineItemsValues>['lineItems']): { error?: string; lineErrors: LineItemErrors } {
    if (!errors) return { lineErrors: [] };
    const list = errors as unknown as Record<string, unknown> & { root?: unknown };
    const lineErrors: LineItemErrors = [];
    for (const [key, entry] of Object.entries(list)) {
        if (!/^\d+$/.test(key) || !entry || typeof entry !== 'object') continue;
        const fields: Partial<Record<keyof LineItem, string>> = {};
        for (const [field, fieldError] of Object.entries(entry as Record<string, unknown>)) {
            const message = messageOf(fieldError);
            if (message) fields[field as keyof LineItem] = message;
        }
        lineErrors[Number(key)] = fields;
    }
    return { error: messageOf(list) ?? messageOf(list.root), lineErrors };
}

/** The customer's address fields a form with line items may hold (quotations: their own; opportunities: none). */
interface CustomerAddressValues {
    organizationId?: string;
    organizationName?: string;
    billingState?: string;
    shippingState?: string;
    copyAddressFromBilling?: boolean;
}

/**
 * The GST split for a record (Jira CRM-111, CRM-168): the customer's state is its shipping address's state, or the
 * billing address's when no shipping state is filled. IGST when that state differs from the Company State
 * (Admin › Company Details), CGST + SGST when it is the same, plain GST while either state is unknown (nothing is
 * assumed). Quotations use their own address; opportunities the picked organization's, found by its saved id or,
 * for a newly picked or changed organization, by its name (as the server links it on save). Undefined while loading.
 */
export function useLineItemGst(customer: CustomerAddressValues, source: GstCustomerSource): { gstType: GstType | null | undefined } {
    const company = useCompanySettings();
    const fromOrganization = source === 'organization';
    const organizationName = (customer.organizationName ?? '').trim();
    const organizationId = fromOrganization ? customer.organizationId || undefined : undefined;
    const byId = useOrganization(organizationId);
    // The saved id still names the organization in the field (an edit that keeps it, or a create from a record).
    const idStillPicked = Boolean(organizationId && byId.data && (!organizationName || sameName(byId.data.organizationName, organizationName)));
    const byName = useFieldRecords('organization', organizationName, {
        enabled: fromOrganization && !idStillPicked && !(organizationId && byId.isPending),
        limit: 1,
    });
    const organization = idStillPicked ? byId.data : byName.records.find((o) => sameName(o.organizationName, organizationName));
    const companyState = company.data?.companyState ?? '';
    const customerState = customerStateOf(fromOrganization ? (organization ?? null) : customer);

    const organizationLoading =
        fromOrganization && ((organizationId && byId.isPending) || (!idStillPicked && Boolean(organizationName) && byName.settledFor === undefined));
    if (company.isPending || organizationLoading) return { gstType: undefined };
    // No explanatory line goes under the GST rows for any split (CRM-182, CRM-185).
    return { gstType: gstTypeFor(companyState, customerState) };
}

/** The form's Product Category, when the lines follow it (CRM-173). */
interface ProductCategoryValues {
    productCategory?: string[];
}

function RhfLineItemsConnected({
    withCurrency = false,
    followProductCategory = false,
    productCategoryHint,
    locked,
    lockedHint,
    withTallySerial = false,
}: Pick<CrmLineItemsSectionProps, 'withCurrency' | 'followProductCategory' | 'productCategoryHint' | 'locked' | 'lockedHint' | 'withTallySerial'>) {
    const { control, setValue, getValues } = useFormContext<CrmLineItemsValues & CustomerAddressValues & ProductCategoryValues>();
    const { errors, isSubmitted } = useFormState({ control, name: ['lineItems', 'exchangeRate'] });

    const currency = useWatch({ control, name: 'currency' });
    const exchangeRate = useWatch({ control, name: 'exchangeRate' });
    const lineItems = useWatch({ control, name: 'lineItems' });
    const lumpSumDiscount = useWatch({ control, name: 'lumpSumDiscount' });
    const roundOff = useWatch({ control, name: 'roundOff' });
    const stored = useWatch({ control, name: ['gstType', ...WRITTEN_TOTALS] });
    const [organizationId, organizationName, billingState, shippingState, copyAddressFromBilling] = useWatch({
        control,
        name: ['organizationId', 'organizationName', 'billingState', 'shippingState', 'copyAddressFromBilling'],
    });
    const tallySerial = useMemo(() => (withTallySerial ? { organizationId: organizationId || undefined } : undefined), [withTallySerial, organizationId]);
    // Quotations (the ones with a currency) carry their own address; opportunities take their organization's.
    const { gstType } = useLineItemGst(
        { organizationId, organizationName, billingState, shippingState, copyAddressFromBilling },
        withCurrency ? 'record' : 'organization',
    );

    // An older quotation in another currency, saved before rates existed, starts with the latest rate (CRM-291), which
    // isn't a change of the user's: the form stays clean until they change something.
    const currencies = useQuotationCurrencies(withCurrency && !locked);
    const legacyRate = withCurrency && !chargesGst(currency) && (exchangeRate === null || exchangeRate === undefined)
        ? currencies.data?.currencies.find((c) => c.code === currencyCodeOf(currency))?.rate
        : undefined;
    useEffect(() => {
        if (legacyRate) setValue('exchangeRate', legacyRate, { shouldDirty: false });
    }, [legacyRate, setValue]);

    const currentValue: CrmLineItemsValues = {
        ...(withCurrency ? { currency: currency || DEFAULT_CURRENCY, exchangeRate: exchangeRate ?? null } : {}),
        lineItems: Array.isArray(lineItems) ? lineItems : [],
        lumpSumDiscount: typeof lumpSumDiscount === 'number' ? lumpSumDiscount : 0,
        roundOff: toRoundOff(roundOff),
        gstType: toGstType(stored[0]),
        ...Object.fromEntries(WRITTEN_TOTALS.map((key, i) => [key, stored[i + 1]])),
    };

    const watchedCategories = useWatch({ control, name: LINE_ITEM_CATEGORY_FIELD });
    // An admin may hide Product Category (Form Builder): then nothing on the form can change it, so the lines don't follow it.
    const categoryField = useFormConfigContext()?.systemFields.get(LINE_ITEM_CATEGORY_FIELD);
    // Same test as the server's `followsProductCategory` (a tombstoned field counts as absent there, so it follows).
    const following = followProductCategory && !(categoryField && !categoryField.isDeleted && isHiddenField(categoryField));
    const productCategories = useMemo(
        () => (following ? (Array.isArray(watchedCategories) ? watchedCategories : []) : undefined),
        [following, watchedCategories]
    );
    // Read at the time of the change (a release may wait for a product lookup): only the lost categories go.
    const releaseCategories = useCallback(
        (lost: string[]) => {
            const current = getValues(LINE_ITEM_CATEGORY_FIELD);
            const list = Array.isArray(current) ? current : [];
            const next = list.filter((category) => !hasCategory(lost, category));
            if (next.length !== list.length) setValue(LINE_ITEM_CATEGORY_FIELD, next, { shouldDirty: true, shouldValidate: isSubmitted || next.length === 0 });
        },
        [getValues, setValue, isSubmitted]
    );

    const handleChange = useCallback(
        <K extends keyof CrmLineItemsValues>(field: K, val: CrmLineItemsValues[K]) => {
            setValue(field as unknown as Path<CrmLineItemsValues>, val as unknown as PathValue<CrmLineItemsValues, Path<CrmLineItemsValues>>, {
                shouldDirty: true,
                // Lines are checked on save; after a failed save, every edit re-checks so fixed fields clear at once.
                shouldValidate: isSubmitted,
            });
        },
        [setValue, isSubmitted],
    );

    const { error, lineErrors } = splitLineItemErrors(errors.lineItems);
    return (
        <CrmLineItemsEditor
            value={currentValue}
            onChange={handleChange}
            error={error}
            lineErrors={lineErrors}
            withCurrency={withCurrency}
            exchangeRateError={messageOf(errors.exchangeRate)}
            gstType={gstType}
            productCategories={productCategories}
            onReleaseProductCategories={following ? releaseCategories : undefined}
            productCategoryHint={productCategoryHint}
            locked={locked}
            lockedHint={lockedHint}
            tallySerial={tallySerial}
        />
    );
}

export function RhfLineItemsSection({ withCurrency = false }: { withCurrency?: boolean } = {}) {
    const rhfContext = useFormContext<CrmLineItemsValues>();
    if (!rhfContext) return null;
    return <RhfLineItemsConnected withCurrency={withCurrency} />;
}

// ══════════════════════════════════════════════════════════════════════
// SAFE HYBRID WRAPPER: CrmLineItemsSection
// ══════════════════════════════════════════════════════════════════════
export function CrmLineItemsSection(props: CrmLineItemsSectionProps = {}) {
    const rhfContext = useFormContext<CrmLineItemsValues>();
    const withCurrency = props.withCurrency ?? false;

    // 1. If explicit value and onChange are provided, render pure controlled component
    if (props.value && props.onChange) {
        return <CrmLineItemsEditor value={props.value} onChange={props.onChange} error={props.error} withCurrency={withCurrency} gstType={props.gstType} />;
    }

    // 2. If legacy form & setField are provided, adapt without RHF
    if (props.form && props.setField) {
        const legacyValue: CrmLineItemsValues = {
            ...(withCurrency ? { currency: props.form.currency || DEFAULT_CURRENCY, exchangeRate: props.form.exchangeRate ?? null } : {}),
            lineItems: Array.isArray(props.form.lineItems) ? props.form.lineItems : [],
            lumpSumDiscount: props.form.lumpSumDiscount || 0,
            roundOff: toRoundOff(props.form.roundOff),
            gstType: props.form.gstType,
        };
        return <CrmLineItemsEditor value={legacyValue} onChange={props.setField} error={props.error} withCurrency={withCurrency} gstType={props.gstType} />;
    }

    // 3. If within a FormProvider, delegate to the RHF connected wrapper
    if (rhfContext) {
        return (
            <RhfLineItemsConnected
                withCurrency={withCurrency}
                followProductCategory={props.followProductCategory}
                productCategoryHint={props.productCategoryHint}
                locked={props.locked}
                lockedHint={props.lockedHint}
                withTallySerial={props.withTallySerial}
            />
        );
    }

    // 4. Fallback safe editor if neither context nor props are supplied
    return <CrmLineItemsEditor value={DEFAULT_LINE_ITEMS_VALUES} onChange={() => {}} error={props.error} withCurrency={withCurrency} />;
}

export default CrmLineItemsSection;
