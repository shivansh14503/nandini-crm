'use client';

import React, { useMemo, useState } from 'react';
import { Box, Button, Chip, IconButton, Tooltip, Typography, type SxProps, type Theme } from '@mui/material';
import ApartmentIcon from '@mui/icons-material/Apartment';
import StarOutlineRoundedIcon from '@mui/icons-material/StarOutlineRounded';
import PhoneOutlinedIcon from '@mui/icons-material/PhoneOutlined';
import EmailOutlinedIcon from '@mui/icons-material/EmailOutlined';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import { getCountryNameByCode } from '@/data/countryMaster';
import { useDropdownOptionLabel, useFormConfigs } from '@/hooks/queries/useFormConfigs';
import { chargesGst, currencyLabel } from '@/lib/currencies';
import { exchangeRateText } from '@/utils/exchangeRateText';
import { currencyCodeOf, LINE_ITEM_LABELS, LINE_ITEM_TAX_RATE_CATEGORY, lineItemSummaryLines, summaryLineText, toLineItem, lineDiscountText } from '@/lib/line-items';
import type { LineItemsValues } from '@/types/lineItem.types';
import { SUMMARY_LINE_COLORS } from '@/components/forms/rhf/CrmLineItemsReadOnly';
import type { LineItem } from '@/types/lineItem.types';
import { useDrawerLayouts } from '@/hooks/queries/useDrawerLayouts';
import { LINE_ITEM_MODULES, SUB_OPPORTUNITY_PARENT_MODULES, drawerFormModule, pruneLayout, type DrawerBadge, type DrawerBlock, type DrawerLayoutDocument, type DrawerLayoutModule, type DrawerSection, type SectionStyle } from '@/lib/drawer-layout';
import type { FormConfigsPayload } from '@/types/formConfig.types';
import { ReadOnlyField } from '@/components/forms/ReadOnlyField';
import { EmailActions, PhoneActions } from '@/components/common/ContactActions';
import { DoubleClickCopyText } from '@/components/common/useDoubleClickCopy';
import { useScorecardBadge } from '@/components/common/scorecard/scorecardDisplay';
import { SALES_STAGE_FIELD, SalesStageChip, useSalesStageColor } from '@/components/opportunities/SalesStageChip';
import { scorecardPaletteHex, scorecardTextColor } from '@/components/common/scorecard/scorecardUtils';
import { findCrmUser } from '@/services/masterData.store';
import { UserAvatar } from '@/components/common/UserAvatar';
import { TICKET_PRIORITY_COLORS, TICKET_STATUS_COLORS } from '@/components/tickets/TicketBadges';
import { BILLING_STATUS_COLORS, SUB_OPPORTUNITY_STATUS_COLORS, SubOpportunityStatusChip, money as rupees } from '@/components/sub-opportunities/subOpportunityUi';
import type { BillingStatus, SubOpportunityListRow, SubOpportunityStatus } from '@/types/subOpportunity.types';
import { ROUTES } from '@/config/constants';
import type { TicketPriority, TicketStatus } from '@/types/ticket.types';
import { DrawerChannelRow, DrawerCopyButton, DrawerSectionCard } from '../DrawerPrimitives';
import { PrimaryTag } from '@/components/common/PrimaryTag';
import { ClampedText } from '@/components/common/ClampedText';
import { linkedRecordHref } from '@/components/common/LinkedRecordField';
import { RecordLink } from '@/components/common/RecordLink';
import { formatAddressLine } from '@/utils/address';
import { fmtDayOrRaw, fmtMoney, fmtNumber, getDisplayFormats, useDisplayFormats } from '@/utils/formats';
import type { DrawerBadgeItem } from '../types';
import { avatarBackground, avatarContent } from './avatar';
import { defaultLayoutFor } from './defaultLayouts';
import { formRuleEffects } from '@/utils/fieldRules';
import { useBusinessToday } from '@/utils/userAvailability';
import { drawerAddressesFor, drawerFieldsFor, fieldDisplayEntries, fieldDisplayValues, isOn, rawFieldValue, type AddressDef, type DrawerFieldDef, type FieldDisplayEntry } from './drawerFields';

/**
 * Renders a drawer layout for a record: the header (title, subtitle, avatar, badges) and each tab's sections. The
 * builder canvas uses the same pieces (SectionShell, BlockBody), so what an admin sees while editing is exactly what
 * users get.
 */

type AnyRecord = Record<string, unknown>;

export interface LayoutCtx {
    module: DrawerLayoutModule;
    record: AnyRecord | null;
    configs: FormConfigsPayload | null;
    fields: Map<string, DrawerFieldDef>;
    addresses: AddressDef[];
    /** Fields a block places explicitly (the "Other custom fields" block skips them). */
    placed: Set<string>;
    /** Values not to show at all (e.g. the record number when Document Series hides it). */
    hidden: ReadonlySet<string>;
    /**
     * The drawer's load of the full record by id (`GET /:id`), when `record` may be a lean list row (CRM-159): a
     * failed load turns the Line items / Totals "Loading line items…" into an error with a retry.
     */
    fullRecord?: FullRecordLoad;
    /** Drawn in the Drawer Layout builder: links don't open records. */
    builder?: boolean;
}

/** How the drawer's `GET /:id` of the record went (see `LayoutCtx.fullRecord`). */
export interface FullRecordLoad {
    /** The load failed (after its retries) and no full record is on hand. */
    failed: boolean;
    /** Ask again. */
    retry?: () => void;
}

export function placedFieldsOf(layout: DrawerLayoutDocument): Set<string> {
    const placed = new Set<string>();
    for (const sections of Object.values(layout.tabs)) for (const s of sections) for (const b of s.blocks) if (b.type === 'field') placed.add(b.field);
    return placed;
}

export function useLayoutCtx(
    module: DrawerLayoutModule,
    record: unknown,
    layout: DrawerLayoutDocument,
    hidden: ReadonlySet<string> = EMPTY_SET,
    configsOverride?: FormConfigsPayload | null,
): LayoutCtx {
    const loaded = useFormConfigs();
    // Field values are formatted while rendering: every drawer using this context re-renders on a formats change.
    useDisplayFormats();
    const configs = configsOverride ?? loaded;
    const fields = useMemo(() => new Map(drawerFieldsFor(configs, module).map((f) => [f.key, f])), [configs, module]);
    const addresses = useMemo(() => drawerAddressesFor(configs, module), [configs, module]);
    const placed = useMemo(() => placedFieldsOf(layout), [layout]);
    // Form Builder › Field Rules (CRM-407): a field the rules hide for this record is hidden here too.
    const today = useBusinessToday();
    const ruleHidden = useMemo(() => formRuleEffects(configs, drawerFormModule(module), record, today).hidden, [configs, module, record, today]);
    const allHidden = useMemo(() => (ruleHidden.size ? new Set([...hidden, ...ruleHidden]) : hidden), [hidden, ruleHidden]);
    return { module, record: (record as AnyRecord | null) ?? null, configs, fields, addresses, placed, hidden: allHidden };
}

const EMPTY_SET: ReadonlySet<string> = new Set();

/**
 * The module's layout for drawers: the admin's saved one (minus anything pointing at fields the form no longer
 * has), or the built-in one until it is saved / while it loads.
 */
export function useDrawerLayout(module: DrawerLayoutModule): { layout: DrawerLayoutDocument; isCustom: boolean } {
    const { data } = useDrawerLayouts();
    const configs = useFormConfigs();
    const saved = data?.[module]?.layout;
    return useMemo(() => {
        if (!saved) return { layout: defaultLayoutFor(module), isCustom: false };
        if (!configs) return { layout: saved, isCustom: true };
        const known = new Set(drawerFieldsFor(configs, module).map((f) => f.key));
        const addresses = new Set(drawerAddressesFor(configs, module).map((a) => a.prefix));
        return { layout: pruneLayout(saved, (k) => known.has(k), (p) => addresses.has(p), defaultLayoutFor(module).header.titleField).doc, isCustom: true };
    }, [saved, configs, module]);
}

// ─── Values ─────────────────────────────────────────────────────────────────────

export function fieldValues(ctx: LayoutCtx, key: string): string[] {
    if (ctx.hidden.has(key)) return [];
    const def = ctx.fields.get(key);
    return def ? fieldDisplayValues(ctx.record, def, ctx.configs) : [];
}

/** `fieldValues` with each entry's primary flag (the primary email comes first and carries the Primary tag). */
function fieldEntries(ctx: LayoutCtx, key: string): FieldDisplayEntry[] {
    if (ctx.hidden.has(key)) return [];
    const def = ctx.fields.get(key);
    return def ? fieldDisplayEntries(ctx.record, def, ctx.configs) : [];
}

function addressParts(ctx: LayoutCtx, prefix: string) {
    const r = ctx.record ?? {};
    const text = (k: string) => (typeof r[`${prefix}${k}`] === 'string' ? String(r[`${prefix}${k}`]).trim() : '');
    const country = text('Country');
    return { street: text('Address') || text('Street'), city: text('City'), state: text('State'), pin: text('PostalCode'), country: country ? getCountryNameByCode(country) || country : '' };
}

/** Custom fields the "Other custom fields" block lists: visible in drawer, not placed elsewhere, with a value. */
function remainingCustomFields(ctx: LayoutCtx): DrawerFieldDef[] {
    return [...ctx.fields.values()].filter((f) => f.custom && f.visibleInDrawer && !ctx.placed.has(f.key) && fieldDisplayValues(ctx.record, f, ctx.configs).length > 0);
}

export function blockHasContent(block: DrawerBlock, ctx: LayoutCtx): boolean {
    switch (block.type) {
        case 'field':
            return fieldValues(ctx, block.field).length > 0;
        case 'address': {
            const a = addressParts(ctx, block.prefix);
            return Boolean(a.street || a.city || a.state || a.pin);
        }
        case 'customFields':
            return remainingCustomFields(ctx).length > 0;
        case 'lineItems':
            return lineItemsOf(ctx).length > 0;
        case 'totals':
            return lineItemsOf(ctx).length > 0 || num(ctx.record?.grandTotal) > 0;
        case 'subOpportunities':
            return subOpportunitiesOf(ctx).length > 0;
        default:
            // Headings, text and dividers don't count: a section of only those is "empty".
            return false;
    }
}

/** Whether the block renders anything for this record (an empty field still shows its empty text unless hidden). */
export function blockIsVisible(block: DrawerBlock, ctx: LayoutCtx): boolean {
    if (block.type === 'field') return !block.hideEmpty || blockHasContent(block, ctx);
    if (block.type === 'customFields' || block.type === 'totals') return blockHasContent(block, ctx);
    return true;
}

export function sectionIsVisible(section: DrawerSection, ctx: LayoutCtx): boolean {
    if (!section.hideEmpty) return section.blocks.length > 0;
    return section.blocks.some((b) => blockHasContent(b, ctx) || (b.type === 'field' && !b.hideEmpty) || b.type === 'lineItems');
}

// ─── Section shell & grid ───────────────────────────────────────────────────────

const SECTION_LOOKS: Record<SectionStyle, { bg: string; border: string; title?: SxProps<Theme>; p?: number; headerStrip?: boolean }> = {
    // The default look matches the form section cards: standard border and a tinted header strip.
    card: { bg: 'var(--mui-palette-background-paper)', border: 'var(--mui-palette-border-main)', headerStrip: true },
    subtle: { bg: 'var(--mui-palette-background-subtle)', border: 'var(--mui-palette-border-light)' },
    highlight: { bg: 'var(--mui-palette-primary-soft)', border: 'var(--mui-palette-primary-softBorder)', title: { color: 'var(--crm-text-blue-900)' } },
    attention: { bg: 'var(--mui-palette-warning-soft)', border: 'var(--mui-palette-warning-softBorder)', title: { color: 'var(--crm-amber-800)', borderLeftColor: 'var(--mui-palette-warning-main)' } },
    plain: { bg: 'transparent', border: 'transparent', p: 0.5 },
};

export const SECTION_STYLE_LABELS: Record<SectionStyle, string> = {
    card: 'Card',
    subtle: 'Subtle',
    highlight: 'Brand',
    attention: 'Amber',
    plain: 'Plain',
};

export function SectionShell({ section, children, action, sx }: { section: DrawerSection; children: React.ReactNode; action?: React.ReactNode; sx?: SxProps<Theme> }) {
    const look = SECTION_LOOKS[section.style] ?? SECTION_LOOKS.card;
    return (
        <DrawerSectionCard title={section.title.trim() || undefined} bg={look.bg} borderColor={look.border} titleSx={look.title} p={look.p ?? 2} headerStrip={look.headerStrip} action={action} sx={sx}>
            {children}
        </DrawerSectionCard>
    );
}

export const sectionGridSx = (columns: 1 | 2): SxProps<Theme> => ({
    display: 'grid',
    gridTemplateColumns: columns === 2 ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)',
    gap: 1.5,
    mt: 0.75,
});

/** Takes the whole row of a two-column section. */
export const blockSpansRow = (block: DrawerBlock): boolean => block.type !== 'field' || block.width === 'full';

// ─── Blocks ─────────────────────────────────────────────────────────────────────

const labelSx: SxProps<Theme> = {
    fontSize: '0.68rem',
    fontWeight: 600,
    color: 'var(--mui-palette-text-secondary)',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
    mb: 0.4,
};

function EmptyValue({ text }: { text: string }) {
    return <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-muted)', fontStyle: 'italic' }}>{text || 'Not provided'}</Typography>;
}

function chipSx(attention: boolean): SxProps<Theme> {
    return attention
        ? { height: 22, fontSize: '0.72rem', fontWeight: 700, backgroundColor: 'var(--crm-amber-100)', color: 'var(--crm-amber-700)', border: '1px solid var(--crm-amber-300)' }
        : { height: 24, fontSize: '0.74rem', fontWeight: 600, backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)', border: '1px solid var(--mui-palette-primary-softBorder)' };
}

const ORG_KEY = /organi[sz]ation|company|trade|mailing|partner/i;

function FieldBlockBody({ block, ctx, sectionStyle }: { block: Extract<DrawerBlock, { type: 'field' }>; ctx: LayoutCtx; sectionStyle: SectionStyle }) {
    const def = ctx.fields.get(block.field);
    const entries = fieldEntries(ctx, block.field);
    const values = entries.map((entry) => entry.text);
    // The Primary tag only means something when the list has a primary entry (emails); other lists show none.
    const isPrimaryAt = (index: number) => entries[index]?.primary === true;
    const label = block.label.trim() || def?.label || block.field;
    const attention = sectionStyle === 'attention';
    // A linked-record field whose Form Builder switch is on opens the record it links to in a new tab (CRM-380).
    const newTabHref = def?.form?.opensRecordInNewTab ? linkedRecordHref(def.form, ctx.record) : undefined;
    const copyable = (text: string) =>
        newTabHref ? (
            <RecordLink href={newTabHref} newTab sx={{ fontWeight: 'inherit', fontSize: 'inherit' }}>
                {text}
            </RecordLink>
        ) : block.copy ? (
            <DoubleClickCopyText>{text}</DoubleClickCopyText>
        ) : (
            text
        );
    const heading = block.showLabel ? <Typography sx={labelSx}>{label}</Typography> : null;

    if (values.length === 0) {
        return (
            <Box>
                {heading}
                <EmptyValue text={block.emptyText} />
            </Box>
        );
    }

    switch (block.display) {
        case 'large':
            return (
                <Box>
                    {heading}
                    <Typography sx={{ fontSize: '0.98rem', fontWeight: 800, color: attention ? 'var(--crm-amber-900)' : 'var(--crm-slate-900)', letterSpacing: '-0.01em' }}>
                        {copyable(values.join(', '))}
                    </Typography>
                </Box>
            );
        case 'emphasis': {
            const Icon = ORG_KEY.test(block.field) ? ApartmentIcon : StarOutlineRoundedIcon;
            return (
                <Box>
                    {heading}
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Icon sx={{ fontSize: 18, color: 'var(--crm-text-blue-600)' }} />
                        <Typography sx={{ fontSize: '0.98rem', fontWeight: 800, color: 'var(--crm-text-blue-700)', wordBreak: 'break-word' }}>{copyable(values.join(', '))}</Typography>
                    </Box>
                </Box>
            );
        }
        case 'chip':
        case 'chips':
            return (
                <Box>
                    {heading}
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.8 }}>
                        {block.display === 'chip' ? (
                            <Chip label={values.join(', ')} size="small" sx={chipSx(attention)} />
                        ) : (
                            values.map((v, i) => (
                                <Box key={`${v}-${i}`} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, minWidth: 0, maxWidth: '100%' }}>
                                    <Chip label={v} size="small" sx={[chipSx(attention), { maxWidth: '100%' }] as SxProps<Theme>} />
                                    {isPrimaryAt(i) && <PrimaryTag />}
                                </Box>
                            ))
                        )}
                    </Box>
                </Box>
            );
        case 'quote':
            return (
                <Box>
                    {heading}
                    <Box
                        sx={{
                            p: 1.2,
                            borderRadius: '6px',
                            backgroundColor: 'var(--mui-palette-background-paper)',
                            border: `1px solid ${attention ? 'var(--crm-orange-200)' : 'var(--mui-palette-border-main)'}`,
                        }}
                    >
                        <Typography component="div" sx={{ fontSize: '0.76rem', color: attention ? 'var(--crm-orange-800)' : 'var(--crm-slate-700)', fontWeight: 500, lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>
                            <ClampedText>&quot;{copyable(values.join(', '))}&quot;</ClampedText>
                        </Typography>
                    </Box>
                </Box>
            );
        case 'channel': {
            const isEmail = def?.type === 'email';
            return (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {values.map((v, i) => (
                        <DrawerChannelRow
                            key={`${v}-${i}`}
                            icon={
                                isEmail ? (
                                    <EmailOutlinedIcon sx={{ fontSize: 16, color: 'var(--crm-text-blue-600)' }} />
                                ) : (
                                    <PhoneOutlinedIcon sx={{ fontSize: 16, color: 'var(--mui-palette-success-main)' }} />
                                )
                            }
                            value={v}
                            tag={isPrimaryAt(i) ? <PrimaryTag /> : undefined}
                            valueWeight={700}
                            caption={block.showLabel ? label : undefined}
                            actions={isEmail ? <EmailActions email={v} /> : <PhoneActions phone={String(rawPhone(ctx, block.field, i) ?? v)} />}
                        />
                    ))}
                </Box>
            );
        }
        case 'person':
            return (
                <Box>
                    {heading}
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                        {(rawList(ctx, block.field).length ? rawList(ctx, block.field) : values).map((raw, i) => (
                            <PersonRow key={`${raw}-${i}`} value={raw} fallback={values[i] ?? raw} />
                        ))}
                    </Box>
                </Box>
            );
        case 'code':
            return (
                <Box>
                    {heading}
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                        {values.map((v, i) => (
                            <Box key={`${v}-${i}`} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25, minWidth: 0, maxWidth: '100%' }}>
                                <Box component="span" sx={codeSx}>
                                    {v}
                                </Box>
                                <DrawerCopyButton text={v} title={`Copy ${label}`} iconColor="var(--mui-palette-text-secondary)" />
                            </Box>
                        ))}
                    </Box>
                </Box>
            );
        case 'masked':
            return (
                <Box>
                    {heading}
                    <MaskedValue value={values.join(', ')} label={label} />
                </Box>
            );
        default:
            // An opportunity's Sales Stage (a sub-opportunity's parent's too) reads as a pill in its stage color, as in the
            // header and the detail view.
            if (drawerFormModule(ctx.module) === 'opportunities' && block.field === SALES_STAGE_FIELD) {
                const stored = rawList(ctx, block.field)[0] ?? '';
                return (
                    <Box>
                        {heading}
                        <SalesStageChip stage={stored} label={values.join(', ')} />
                    </Box>
                );
            }
            return block.showLabel ? (
                <ReadOnlyField label={label} value={copyable(values.join(', '))} clamp />
            ) : (
                <Typography component="div" sx={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--crm-slate-900)', wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>
                    <ClampedText>{copyable(values.join(', '))}</ClampedText>
                </Typography>
            );
    }
}

const codeSx: SxProps<Theme> = {
    fontFamily: 'monospace',
    fontSize: '0.82rem',
    fontWeight: 700,
    color: 'var(--crm-slate-900)',
    backgroundColor: 'var(--mui-palette-background-hover)',
    border: '1px solid var(--mui-palette-border-main)',
    borderRadius: '6px',
    px: 1,
    py: 0.2,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
};

/** Stored values of a field as a list of strings (users are stored by username). */
function rawList(ctx: LayoutCtx, key: string): string[] {
    const def = ctx.fields.get(key);
    if (!def || ctx.hidden.has(key)) return [];
    const raw = rawFieldValue(ctx.record, def);
    return (Array.isArray(raw) ? raw : [raw]).filter((v) => typeof v === 'string' && v.trim()).map((v) => String(v));
}

/** A user: profile photo (else initials in a brand circle), name, and role • department when the user is known. */
function PersonRow({ value, fallback }: { value: string; fallback: string }) {
    const user = findCrmUser(value);
    const name = user?.name || fallback;
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
            <UserAvatar
                name={name}
                photoUrl={user?.photoUrl}
                size={34}
                sx={{
                    fontSize: '0.78rem',
                    background: 'linear-gradient(135deg, var(--crm-fill-blue-600) 0%, var(--crm-fill-blue-700) 100%)',
                    boxShadow: '0 2px 8px rgb(var(--crm-accent-rgb) / 0.25)',
                }}
            />
            <Box sx={{ minWidth: 0 }}>
                <Typography noWrap sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)', lineHeight: 1.3 }}>
                    {name}
                </Typography>
                {user && (
                    <Typography noWrap sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>
                        {[user.role, user.department].filter(Boolean).join(' • ')}
                    </Typography>
                )}
            </Box>
        </Box>
    );
}

/** All but the last 4 characters hidden until the eye button is pressed; copy always copies the whole value. */
function MaskedValue({ value, label }: { value: string; label: string }) {
    const [shown, setShown] = useState(false);
    const masked = value.length > 4 ? `•••• ${value.slice(-4)}` : value;
    return (
        <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, minWidth: 0, maxWidth: '100%' }}>
            <Box component="span" sx={{ fontFamily: 'monospace', fontSize: '0.86rem', fontWeight: 600, color: 'var(--crm-slate-900)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {shown ? value : masked}
            </Box>
            <Tooltip title={shown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}>
                <IconButton
                    size="small"
                    onClick={() => setShown((v) => !v)}
                    aria-label={shown ? `Hide ${label}` : `Show ${label}`}
                    sx={{ width: 32, height: 32, color: 'var(--mui-palette-text-secondary)', '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' } }}
                >
                    {shown ? <VisibilityOffOutlinedIcon sx={{ fontSize: 16 }} /> : <VisibilityOutlinedIcon sx={{ fontSize: 16 }} />}
                </IconButton>
            </Tooltip>
            <DrawerCopyButton text={value} title={`Copy ${label}`} iconColor="var(--mui-palette-text-secondary)" />
        </Box>
    );
}

/** The stored phone (E.164) behind a formatted value, so call / SMS links get the real number. */
function rawPhone(ctx: LayoutCtx, key: string, index: number): unknown {
    const def = ctx.fields.get(key);
    if (!def) return undefined;
    const raw = rawFieldValue(ctx.record, def);
    return Array.isArray(raw) ? raw[index] : raw;
}

/** The address on one line (street, city, state, PIN, country), as the record's detail view shows it. */
function AddressBlockBody({ block, ctx }: { block: Extract<DrawerBlock, { type: 'address' }>; ctx: LayoutCtx }) {
    const a = addressParts(ctx, block.prefix);
    if (!a.street && !a.city && !a.state && !a.pin) return <EmptyValue text={block.emptyText || 'No address'} />;
    const line = formatAddressLine({ street: a.street, city: a.city, state: a.state, postalCode: a.pin, country: a.country });
    return (
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', minWidth: 0 }}>
            <PlaceOutlinedIcon sx={{ fontSize: 16, mt: 0.2, flexShrink: 0, color: 'var(--crm-text-blue-600)' }} />
            <Typography sx={{ flex: 1, minWidth: 0, fontSize: '0.84rem', color: 'var(--mui-palette-text-primary)', fontWeight: 500, lineHeight: 1.45, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {line}
            </Typography>
            <DrawerCopyButton text={line} title="Copy address" iconColor="var(--mui-palette-text-secondary)" />
        </Box>
    );
}

function CustomFieldsBody({ ctx, columns, placeholder }: { ctx: LayoutCtx; columns: 1 | 2; placeholder?: React.ReactNode }) {
    const rest = remainingCustomFields(ctx);
    if (rest.length === 0) return <>{placeholder ?? null}</>;
    return (
        <Box sx={{ ...(sectionGridSx(columns) as object), mt: 0 }}>
            {placeholder}
            {rest.map((f) => {
                const values = fieldDisplayValues(ctx.record, f, ctx.configs);
                const raw = rawFieldValue(ctx.record, f);
                const text = typeof raw === 'string' ? raw : '';
                return (
                    <ReadOnlyField
                        key={f.key}
                        label={f.label}
                        value={values.join(', ')}
                        copyable={f.type === 'uppercase'}
                        actions={f.type === 'phone' && text ? <PhoneActions phone={text} /> : f.type === 'email' && text ? <EmailActions email={text} /> : undefined}
                        sx={f.type === 'textarea' || f.type === 'multiselect' ? { gridColumn: '1 / -1' } : undefined}
                    />
                );
            })}
        </Box>
    );
}

// ─── Line items & totals (opportunities, quotations) ────────────────────────────

const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : Number(value) || 0);

/** A percentage discount: `12.5%` as stored until the company saves its formats, then in its grouping (≤ 2 decimals, as line items). */
const formatPercent = (value: number): string => `${getDisplayFormats().customized ? fmtNumber(value, { maxDecimals: 2 }) : value}%`;

/** The record's lines in the shared line item shape (Jira CRM-111; lines saved before it read as Rate / % / `18%`). */
function lineItemsOf(ctx: LayoutCtx): LineItem[] {
    if (!LINE_ITEM_MODULES.includes(ctx.module)) return [];
    const items = ctx.record?.lineItems;
    return Array.isArray(items) ? items.map((item) => toLineItem(item as Record<string, unknown>)) : [];
}

/** Amounts in the record's currency: quotations have one, opportunities are in ₹. */
function moneyFor(ctx: LayoutCtx): (value: number) => string {
    const currency = typeof ctx.record?.currency === 'string' ? ctx.record.currency : undefined;
    const currencyCode = currencyCodeOf(currency);
    return (value) => fmtMoney(value, { minDecimals: 0, maxDecimals: 2, currencyCode });
}

const smallLabelSx: SxProps<Theme> = { fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)' };

/**
 * A lean list row (CRM-159: list responses leave the line items out) shown while the drawer loads the full record by
 * id: its lines aren't known yet, which is not the same as having none.
 */
function lineItemsPending(ctx: LayoutCtx): boolean {
    return LINE_ITEM_MODULES.includes(ctx.module) && Boolean(ctx.record) && !Array.isArray(ctx.record?.lineItems);
}

/** Instead of the lines while they are pending: "Loading line items…", or once the record's load failed an error and a retry. */
function LineItemsLoading({ ctx }: { ctx: LayoutCtx }) {
    const load = ctx.fullRecord;
    if (!load?.failed) return <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-secondary)' }}>Loading line items…</Typography>;
    return (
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
                Couldn&apos;t load the line items.
            </Typography>
            {load.retry && (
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
            )}
        </Box>
    );
}

function LineItemsBody({ block, ctx }: { block: Extract<DrawerBlock, { type: 'lineItems' }>; ctx: LayoutCtx }) {
    const items = lineItemsOf(ctx);
    const taxLabel = useDropdownOptionLabel(LINE_ITEM_TAX_RATE_CATEGORY);
    const money = moneyFor(ctx);
    const currency = ctx.module === 'quotations' && typeof ctx.record?.currency === 'string' ? currencyCodeOf(ctx.record.currency) : '';
    // Outside the rupee a quotation carries no GST (CRM-291).
    const withGst = chargesGst(currency);
    const rateText = exchangeRateText(currency, typeof ctx.record?.exchangeRate === 'number' ? ctx.record.exchangeRate : null);
    if (lineItemsPending(ctx)) return <LineItemsLoading ctx={ctx} />;
    if (items.length === 0) {
        return (
            <Box sx={{ p: 2.5, textAlign: 'center', backgroundColor: 'var(--mui-palette-background-subtle)', borderRadius: '8px', border: '1px dashed var(--mui-palette-border-main)' }}>
                <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-secondary)' }}>{block.emptyText || 'No line items yet.'}</Typography>
            </Box>
        );
    }
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            {currency && (
                <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)', textAlign: 'right' }}>
                    Currency: {currencyLabel(currency)}
                    {rateText && ` · Exchange Rate: ${rateText}`}
                </Typography>
            )}
            {items.map((item, idx) => (
                <Box key={item.id || idx} sx={{ p: 1.5, borderRadius: '8px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)' }}>
                    <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 1.5, mb: 1 }}>
                        <Box sx={{ minWidth: 0 }}>
                            <Typography sx={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--crm-slate-900)', wordBreak: 'break-word' }}>{item.productName || 'Item'}</Typography>
                            {item.tallySerialNo && (
                                <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', mt: 0.3 }}>
                                    {LINE_ITEM_LABELS.tallySerialNo}: <Box component="span" sx={{ fontWeight: 600, color: 'var(--crm-slate-900)', fontVariantNumeric: 'tabular-nums' }}>{item.tallySerialNo}</Box>
                                </Typography>
                            )}
                            {item.description && (
                                <Typography component="div" sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', mt: 0.3, lineHeight: 1.4 }}>
                                    <ClampedText toggleFontSize="0.72rem">{item.description}</ClampedText>
                                </Typography>
                            )}
                        </Box>
                        <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                            <Typography sx={smallLabelSx}>{LINE_ITEM_LABELS.taxableAmount}</Typography>
                            <Typography sx={{ fontSize: '0.92rem', fontWeight: 800, color: 'var(--crm-green-700)', whiteSpace: 'nowrap' }}>{money(item.taxableAmount)}</Typography>
                        </Box>
                    </Box>
                    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: `repeat(${withGst ? 5 : 4}, minmax(0, 1fr))` }, gap: 1, pt: 1, borderTop: '1px dashed var(--mui-palette-border-main)', fontSize: '0.75rem' }}>
                        <Box>
                            <Typography sx={smallLabelSx}>{LINE_ITEM_LABELS.quantity}</Typography>
                            <Typography sx={{ fontSize: '0.78rem', fontWeight: 600 }}>{fmtNumber(item.quantity, { maxDecimals: 2 })}</Typography>
                        </Box>
                        <Box>
                            <Typography sx={smallLabelSx}>{LINE_ITEM_LABELS.rate}</Typography>
                            <Typography sx={{ fontSize: '0.78rem', fontWeight: 600 }}>{money(item.rate)}</Typography>
                        </Box>
                        <Box>
                            <Typography sx={smallLabelSx}>{LINE_ITEM_LABELS.grossAmount}</Typography>
                            <Typography sx={{ fontSize: '0.78rem', fontWeight: 600 }}>{money(item.grossAmount)}</Typography>
                        </Box>
                        <Box>
                            <Typography sx={smallLabelSx}>{LINE_ITEM_LABELS.discount}</Typography>
                            <Typography sx={{ fontSize: '0.78rem', fontWeight: 600, color: item.discount > 0 ? 'var(--mui-palette-error-main)' : undefined }}>
                                {lineDiscountText(item, money, formatPercent) || '—'}
                            </Typography>
                        </Box>
                        {withGst && (
                            <Box>
                                <Typography sx={smallLabelSx}>{LINE_ITEM_LABELS.taxRate}</Typography>
                                <Typography sx={{ fontSize: '0.78rem', fontWeight: 600 }}>{item.taxRate ? taxLabel(item.taxRate) : '—'}</Typography>
                            </Box>
                        )}
                    </Box>
                </Box>
            ))}
        </Box>
    );
}

function TotalsBody({ ctx }: { ctx: LayoutCtx }) {
    const money = moneyFor(ctx);
    // The Summary Breakdown, as on the record's Line Items (Jira CRM-111).
    const lines = lineItemSummaryLines({ ...(ctx.record ?? {}), lineItems: lineItemsOf(ctx) } as Partial<LineItemsValues>);
    if (lineItemsPending(ctx)) return <LineItemsLoading ctx={ctx} />;
    if (lines.length === 0) return <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-secondary)' }}>No line items yet.</Typography>;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {lines.map((line) =>
                line.tone === 'grand' ? (
                    <React.Fragment key={line.key}>
                        <Box sx={{ height: '1px', backgroundColor: 'var(--mui-palette-border-strong)', my: 0.5 }} />
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1.5 }}>
                            <Typography sx={{ fontSize: '0.94rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>{line.label}</Typography>
                            <Typography sx={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--crm-green-700)', whiteSpace: 'nowrap' }}>{money(line.amount)}</Typography>
                        </Box>
                    </React.Fragment>
                ) : (
                    <Box key={line.key} sx={{ display: 'flex', justifyContent: 'space-between', gap: 1.5 }}>
                        <Typography sx={{ fontSize: '0.82rem', fontWeight: line.tone === 'strong' ? 700 : 400, color: 'var(--mui-palette-text-secondary)', minWidth: 0 }}>{line.label}</Typography>
                        <Typography sx={{ fontSize: '0.84rem', fontWeight: line.tone === 'strong' ? 700 : 600, color: SUMMARY_LINE_COLORS[line.tone], whiteSpace: 'nowrap' }}>
                            {summaryLineText(line, money)}
                        </Typography>
                    </Box>
                ),
            )}
        </Box>
    );
}

// ─── Sub-opportunities (opportunities, CRM-633) ─────────────────────────────────

/** The opportunity's sub-opportunities (added to the record from its Billing summary, see `useWithBillingValues`). */
function subOpportunitiesOf(ctx: LayoutCtx): SubOpportunityListRow[] {
    if (!SUB_OPPORTUNITY_PARENT_MODULES.includes(ctx.module)) return [];
    const rows = ctx.record?.subOpportunities;
    return Array.isArray(rows) ? (rows as SubOpportunityListRow[]) : [];
}

/** The Billing summary is still loading (its rows aren't known yet, which is not the same as having none). */
function subOpportunitiesPending(ctx: LayoutCtx): boolean {
    return SUB_OPPORTUNITY_PARENT_MODULES.includes(ctx.module) && Boolean(ctx.record) && !Array.isArray(ctx.record?.subOpportunities);
}

/**
 * One card per sub-opportunity: its number (opens its page in a new tab, so the drawer stays), Status and Grand Total,
 * then its Invoice No and Invoice Date. Cards stack, so it fits a phone-width drawer.
 */
function SubOpportunitiesBody({ block, ctx }: { block: Extract<DrawerBlock, { type: 'subOpportunities' }>; ctx: LayoutCtx }) {
    const rows = subOpportunitiesOf(ctx);
    if (subOpportunitiesPending(ctx)) {
        const failed = ctx.record?.subOpportunitiesFailed === true;
        return (
            <Typography role={failed ? 'alert' : undefined} sx={{ fontSize: '0.82rem', color: failed ? 'var(--mui-palette-error-main)' : 'var(--mui-palette-text-secondary)' }}>
                {failed ? "Couldn't load the sub-opportunities." : 'Loading sub-opportunities…'}
            </Typography>
        );
    }
    if (rows.length === 0) {
        return (
            <Box sx={{ p: 2.5, textAlign: 'center', backgroundColor: 'var(--mui-palette-background-subtle)', borderRadius: '8px', border: '1px dashed var(--mui-palette-border-main)' }}>
                <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-secondary)' }}>{block.emptyText || 'No sub-opportunities yet.'}</Typography>
            </Box>
        );
    }
    const detail = (label: string, value: string) => (
        <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', minWidth: 0, overflowWrap: 'anywhere' }}>
            {label}: <Box component="span" sx={{ fontWeight: 600, color: 'var(--crm-slate-900)', fontVariantNumeric: 'tabular-nums' }}>{value}</Box>
        </Typography>
    );
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {rows.map((sub) => (
                <Box key={sub.id} sx={{ p: 1.5, borderRadius: '8px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)', minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, mb: 0.75 }}>
                        {ctx.builder ? (
                            <Typography sx={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--crm-text-blue-700)' }}>{sub.subOpportunityCode}</Typography>
                        ) : (
                            <RecordLink href={ROUTES.SUB_OPPORTUNITY_DETAIL(sub.id)} newTab sx={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--crm-text-blue-700)' }}>
                                {sub.subOpportunityCode}
                            </RecordLink>
                        )}
                        <SubOpportunityStatusChip status={sub.status} />
                        <Typography sx={{ ml: 'auto', fontSize: '0.92rem', fontWeight: 800, color: 'var(--crm-green-700)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                            {rupees(sub.grandTotal)}
                        </Typography>
                    </Box>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2, rowGap: 0.25, pt: 0.75, borderTop: '1px dashed var(--mui-palette-border-main)' }}>
                        {detail('Invoice No', sub.invoiceNo || 'Not set yet')}
                        {detail('Invoice Date', sub.invoiceDate ? fmtDayOrRaw(sub.invoiceDate) : 'Not set yet')}
                    </Box>
                </Box>
            ))}
        </Box>
    );
}

/**
 * One block's content. `placeholder` (builder only) is shown inside the "Other custom fields" block so it can be
 * found and moved even when the sample record has no custom values.
 */
export function BlockBody({ block, ctx, section, placeholder }: { block: DrawerBlock; ctx: LayoutCtx; section: DrawerSection; placeholder?: React.ReactNode }) {
    switch (block.type) {
        case 'field':
            return <FieldBlockBody block={block} ctx={ctx} sectionStyle={section.style} />;
        case 'heading':
            return <Typography sx={{ fontSize: '0.86rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>{block.text || 'Heading'}</Typography>;
        case 'text':
            return <ClampedText sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.5 }}>{block.text}</ClampedText>;
        case 'divider':
            return <Box sx={{ height: '1px', backgroundColor: 'var(--mui-palette-border-main)', my: 0.5 }} />;
        case 'address':
            return <AddressBlockBody block={block} ctx={ctx} />;
        case 'customFields':
            return <CustomFieldsBody ctx={ctx} columns={section.columns} placeholder={placeholder} />;
        case 'lineItems':
            return <LineItemsBody block={block} ctx={ctx} />;
        case 'totals':
            return <TotalsBody ctx={ctx} />;
        case 'subOpportunities':
            return <SubOpportunitiesBody block={block} ctx={ctx} />;
        default:
            return null;
    }
}

/** A tab's sections as users see them: empty fields and sections fold away. */
export function LayoutTabSections({ sections, ctx }: { sections: DrawerSection[]; ctx: LayoutCtx }) {
    const visible = sections.filter((s) => sectionIsVisible(s, ctx));
    if (visible.length === 0) {
        return <Typography sx={{ fontSize: '0.84rem', color: 'var(--mui-palette-text-muted)', textAlign: 'center', py: 4 }}>Nothing to show here yet.</Typography>;
    }
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {visible.map((section) => (
                <SectionShell key={section.id} section={section}>
                    <Box sx={sectionGridSx(section.columns)}>
                        {section.blocks
                            .filter((b) => blockIsVisible(b, ctx))
                            .map((b) => (
                                <Box key={b.id} sx={{ minWidth: 0, ...(section.columns === 2 && blockSpansRow(b) ? { gridColumn: '1 / -1' } : {}) }}>
                                    <BlockBody block={b} ctx={ctx} section={section} />
                                </Box>
                            ))}
                    </Box>
                </SectionShell>
            ))}
        </Box>
    );
}

// ─── Header ─────────────────────────────────────────────────────────────────────

const BADGE_TONES: Record<Exclude<DrawerBadge['style'], 'auto'>, Pick<DrawerBadgeItem, 'color' | 'backgroundColor' | 'borderColor'>> = {
    neutral: { color: 'var(--crm-slate-600)', backgroundColor: 'var(--mui-palette-background-hover)', borderColor: 'var(--mui-palette-border-strong)' },
    brand: { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)', borderColor: 'var(--mui-palette-primary-softBorder)' },
    success: { color: 'var(--crm-emerald-700)', backgroundColor: 'var(--mui-palette-success-soft)', borderColor: 'var(--mui-palette-success-softBorder)' },
    warning: { color: 'var(--crm-amber-700)', backgroundColor: 'var(--mui-palette-warning-soft)', borderColor: 'var(--mui-palette-warning-softBorder)' },
    danger: { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
};

export const BADGE_STYLE_LABELS: Record<DrawerBadge['style'], string> = {
    auto: 'Value colours (Rating, stage, status, priority, …)',
    neutral: 'Neutral grey',
    brand: 'Brand (blue / green)',
    success: 'Green',
    warning: 'Amber',
    danger: 'Red',
};

type Tone = Pick<DrawerBadgeItem, 'color' | 'backgroundColor' | 'borderColor'>;
const pill = (c: { bg: string; color: string; border: string }): Tone => ({ color: c.color, backgroundColor: c.bg, borderColor: c.border });

/** Contract status in the colours of its default score cards (palette names), so drawer and list agree. */
const CONTRACT_STATUS_PALETTE: Record<string, string> = { 'Not Started': 'Sky', 'In Progress': 'Yellow', Signed: 'Teal', Expired: 'Red' };

/** The tinted pill a scorecard colour gets (same mix as the scorecard drawer badge). */
const paletteTone = (color: string): Tone => ({
    color: scorecardTextColor(color),
    backgroundColor: `color-mix(in srgb, ${color} 14%, var(--mui-palette-background-paper))`,
    borderColor: `color-mix(in srgb, ${color} 38%, transparent)`,
});

/** Colours of an "auto" badge from what the value means (stages, statuses, priorities, money). */
function autoTone(module: DrawerLayoutModule, field: string, value: string, salesStageColor?: (stage: string) => string | undefined): Tone {
    if (module === 'contracts' && field === 'status') {
        const name = CONTRACT_STATUS_PALETTE[value];
        return name ? paletteTone(scorecardPaletteHex(name)) : BADGE_TONES.neutral;
    }
    // A referral's Active / Inactive reads like an organization's Account Status.
    if (module === 'referrals' && field === 'status') return value === 'Inactive' ? BADGE_TONES.warning : BADGE_TONES.success;
    // A sub-opportunity's In Process / Closed Won / Cancelled, as on its chip (CRM-622).
    if (module === 'sub-opportunities' && field === 'status') {
        const color = SUB_OPPORTUNITY_STATUS_COLORS[value as SubOpportunityStatus];
        return color
            ? { color, backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)`, borderColor: `color-mix(in srgb, ${color} 30%, transparent)` }
            : BADGE_TONES.neutral;
    }
    // An opportunity's Billing Status, as on its Billing card (CRM-633).
    if (field === 'billingStatus') {
        const color = BILLING_STATUS_COLORS[value as BillingStatus];
        return color
            ? { color, backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)`, borderColor: `color-mix(in srgb, ${color} 30%, transparent)` }
            : BADGE_TONES.neutral;
    }
    switch (field) {
        case 'status':
        case 'grandTotal':
            return BADGE_TONES.success;
        case 'salesStage': {
            // The stage's score card color, as in the list and the detail view (Jira CRM-240).
            const color = drawerFormModule(module) === 'opportunities' ? salesStageColor?.(value) : undefined;
            if (color) return paletteTone(color);
            if (value === 'Closed Won') return BADGE_TONES.success;
            if (value === 'Closed Lost') return BADGE_TONES.danger;
            if (value === 'Negotiation' || value === 'Proposal/Price Quote') return BADGE_TONES.warning;
            return BADGE_TONES.brand;
        }
        case 'quoteStage':
            if (value === 'Confirmed' || value === 'Accepted') return BADGE_TONES.success;
            if (value === 'Closed Lost' || value === 'Rejected') return BADGE_TONES.danger;
            if (value === 'Negotiation' || value === 'On Hold') return BADGE_TONES.warning;
            return value === 'Sent' ? BADGE_TONES.brand : BADGE_TONES.neutral;
        case 'accountStatus':
            return value === 'Inactive' ? BADGE_TONES.warning : BADGE_TONES.success;
        case 'leftJob':
            return value === 'Yes' ? BADGE_TONES.danger : BADGE_TONES.success;
        case 'ticketPriority': {
            const c = TICKET_PRIORITY_COLORS[value as TicketPriority];
            return c ? pill(c) : BADGE_TONES.neutral;
        }
        case 'ticketStatus': {
            const c = TICKET_STATUS_COLORS[value as TicketStatus];
            return c ? pill(c) : BADGE_TONES.neutral;
        }
        default:
            return BADGE_TONES.neutral;
    }
}

export interface LayoutHeader {
    title: string;
    subtitle: string;
    avatarIcon: React.ReactNode | undefined;
    avatarBg: string;
    /** Badges with the layout badge each came from (`null` when it renders nothing for this record). */
    badges: { badge: DrawerBadge; item: DrawerBadgeItem | null }[];
    /** The lead's Rating (Hot / Warm / Cold) and why: shown in its own box under the header buttons, never as a badge. */
    rating: { value: string; reason?: string } | null;
}

/** The Rating has a fixed place in the header (its own box), so a layout never shows it as a badge. */
export const isRatingBadge = (badge: DrawerBadge) => badge.field === 'rating';

/** Header of a drawer from its layout. `showEmptyBadges` (builder) keeps empty badges, labelled with the field name. */
export function useLayoutHeader(layout: DrawerLayoutDocument, ctx: LayoutCtx, showEmptyBadges = false): LayoutHeader {
    const scorecardBadge = useScorecardBadge(drawerFormModule(ctx.module), ctx.record);
    const salesStageColor = useSalesStageColor();
    const { header } = layout;
    const first = (key: string) => fieldValues(ctx, key).join(', ');
    const title = first(header.titleField) || (ctx.record ? '—' : 'Record');
    const subtitle = header.subtitleFields.map(first).filter(Boolean).join(' • ');
    const hot = header.hotAvatar && ctx.record?.rating === 'Hot';

    const ratingValue = ctx.module === 'leads' && !ctx.hidden.has('rating') && typeof ctx.record?.rating === 'string' ? ctx.record.rating.trim() : '';
    const rating = ratingValue ? { value: ratingValue, reason: typeof ctx.record?.ratingReason === 'string' ? ctx.record.ratingReason : undefined } : null;

    const badges = header.badges.filter((b) => !isRatingBadge(b)).map((badge) => {
        const def = ctx.fields.get(badge.field);
        // A yes / no value shows its badge (the prefix, or the field's name) only while it is on.
        if (def?.type === 'checkbox') {
            const on = !ctx.hidden.has(badge.field) && isOn(def ? rawFieldValue(ctx.record, def) : undefined);
            const text = badge.prefix.trim() || def.label;
            if (!on) return { badge, item: showEmptyBadges ? { label: `${text} (off)`, ...BADGE_TONES.neutral } : null };
            return { badge, item: { label: text, ...(badge.style === 'auto' ? BADGE_TONES.success : BADGE_TONES[badge.style]) } };
        }
        const values = fieldValues(ctx, badge.field);
        if (values.length === 0 && (badge.hideEmpty || !showEmptyBadges)) {
            if (!showEmptyBadges) return { badge, item: null };
            return { badge, item: { label: `${badge.prefix}${def?.label ?? badge.field} (empty)`, ...BADGE_TONES.neutral } };
        }
        const label = `${badge.prefix}${values.join(', ') || '—'}`;
        if (badge.style !== 'auto') return { badge, item: { label, ...BADGE_TONES[badge.style] } };
        if (scorecardBadge && scorecardBadge.fieldKey === badge.field) return { badge, item: { ...scorecardBadge, label: `${badge.prefix}${scorecardBadge.label}` } };
        return { badge, item: { label, ...autoTone(ctx.module, badge.field, String(def ? (rawFieldValue(ctx.record, def) ?? '') : ''), salesStageColor) } };
    });

    return { title, subtitle, avatarIcon: avatarContent(header.avatar), avatarBg: avatarBackground(header.avatar, hot), badges, rating };
}
