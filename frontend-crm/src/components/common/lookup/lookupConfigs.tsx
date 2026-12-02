'use client';

import React from 'react';
import { Box, IconButton, Tooltip, Typography } from '@mui/material';
import PhoneInTalkOutlinedIcon from '@mui/icons-material/PhoneInTalkOutlined';
import SmsOutlinedIcon from '@mui/icons-material/SmsOutlined';
import WhatsAppIcon from '@mui/icons-material/WhatsApp';
import { smsHref, telHref, whatsappHref } from '@/utils/contactLinks';
import type { CrmUser } from '@/types/user.types';
import { CRM_USER_DEPARTMENTS } from '@/types/user.types';
import type { ExtendedOrganization } from '@/types/organization.types';
import type { Contact } from '@/types/contact.types';
import type { Opportunity } from '@/types/opportunity.types';
import type { NatureOfCallItem } from '@/types/ticket.types';
import type { PartnerCompany, PartnerCompanyContact } from '@/types/partner.types';
import type { Product } from '@/types/product.types';
import type { Referral } from '@/types/referral.types';
import { CUSTOMER_TYPES, ENTITY_TYPES, NATURE_OF_BUSINESS } from '@/components/organizations/constants';
import { findCrmUser } from '@/services/masterData.store';
import { UserAwayChip } from '@/components/common/UserAwayChip';
import { getCountryNameByCode } from '@/data/addressMaster';
import { formatDateTime } from '@/utils/date';
import { fmtMoney } from '@/utils/formats';
import { opportunityLabel } from '@/utils/opportunityLabel';
import { splitMulti } from '@/types/lookup.types';
import type { LookupColumn, LookupCopy, LookupFilterField, LookupFilterValues, LookupSearchPredicate } from '@/types/lookup.types';
import type { FilterCondition, FilterCriteria } from '@/components/common/TableFilter/types';

/**
 * How a picker runs on the server (GenericLookupModal's server mode over `POST /api/<module>/query`, CRM-153): its
 * filter values as list criteria with the same matching as `searchPredicate` (text filters contain, case-insensitive;
 * "Any Number" on digits; multiselects keep the picked values), plus a fixed quick view pill and the server sort key
 * of each sortable column.
 */
export interface LookupServerSpec {
    toCriteria: (filters: LookupFilterValues) => Pick<FilterCriteria, 'conditions'>;
    /** Quick view pill always applied (e.g. Active referrals only). */
    pill?: string;
    /** Server sort key by column id; `null`: the server can't sort by it. Columns not listed sort by their id. */
    sortBy?: Record<string, string | null>;
}

export interface LookupPreset<T> {
    title: string;
    subtitle: string;
    searchPlaceholder: string;
    columns: LookupColumn<T>[];
    filterFields: LookupFilterField[];
    searchPredicate: LookupSearchPredicate<T>;
    showSearchBox?: boolean;
    emptyMessage?: string;
    recordLabel?: { one: string; other: string };
    /** Present when the picker can run on the server (organizations, contacts, opportunities, products, referrals). */
    serverSpec?: LookupServerSpec;
}

// ─── Server criteria helpers ──────────────────────────────────────────────────

type Conditions = Record<string, FilterCondition>;

/** Builds list criteria from filter values, leaving out the empty ones. */
function criteriaOf(build: (add: { contains: (key: string, value?: string) => void; anyOf: (key: string, multi?: string) => void }) => void) {
    const conditions: Conditions = {};
    build({
        contains: (key, value) => {
            const v = value?.trim();
            if (v) conditions[key] = { op: 'contains', value: v };
        },
        anyOf: (key, multi) => {
            const values = splitMulti(multi);
            if (values.length) conditions[key] = { op: 'in', values };
        },
    });
    return { conditions };
}

/** A picker's filter values (its locked ones applied) as list criteria (null when none applies), e.g. for `POST /resolve` or a count. */
export function lookupCriteria(spec: LookupServerSpec | undefined, filters: LookupFilterValues | undefined): Pick<FilterCriteria, 'conditions'> | null {
    if (!spec || !filters) return null;
    const criteria = spec.toCriteria(filters);
    return Object.keys(criteria.conditions).length ? criteria : null;
}

/** A preset with a field's own wording (see LookupCopy) applied; unchanged without one. */
export function applyLookupCopy<T>(preset: LookupPreset<T>, copy?: LookupCopy): LookupPreset<T> {
    if (!copy) return preset;
    return {
        ...preset,
        title: copy.title ?? preset.title,
        subtitle: copy.subtitle ?? preset.subtitle,
        emptyMessage: copy.emptyMessage ?? preset.emptyMessage,
        recordLabel: copy.recordLabel ?? preset.recordLabel,
        filterFields: preset.filterFields.map((f) => ({ ...f, ...copy.filters?.[f.key] })),
        columns: preset.columns
            .filter((c) => copy.columns?.[c.id] !== null)
            .map((c) => (copy.columns?.[c.id] ? { ...c, label: copy.columns[c.id] as string } : c)),
    };
}

// ─── Shared cell renderers ────────────────────────────────────────────────────

export function StatusChip({ status }: { status: string }) {
    const isActive = status === 'Active';
    const isInactive = status === 'Inactive';
    const bg = isActive ? 'var(--mui-palette-success-soft)' : isInactive ? 'var(--mui-palette-error-soft)' : 'var(--mui-palette-background-hover)';
    const color = isActive ? 'var(--crm-emerald-600)' : isInactive ? 'var(--mui-palette-error-main)' : 'var(--mui-palette-text-secondary)';
    const border = isActive ? 'var(--mui-palette-success-softBorder)' : isInactive ? 'var(--mui-palette-error-softBorder)' : 'var(--mui-palette-border-main)';
    const dot = isActive ? 'var(--crm-emerald-500)' : isInactive ? 'var(--crm-red-500)' : 'var(--mui-palette-text-muted)';
    return (
        <Box
            component="span"
            sx={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 0.6,
                px: 0.9,
                py: 0.2,
                borderRadius: '12px',
                fontSize: '0.72rem',
                fontWeight: 700,
                backgroundColor: bg,
                color,
                border: `1px solid ${border}`,
            }}
        >
            <Box component="span" sx={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: dot }} />
            {status || '-'}
        </Box>
    );
}

const PrimaryText = ({ children }: { children: React.ReactNode }) => (
    <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--crm-blue-700)', '&:hover': { textDecoration: 'underline' } }}>
        {children}
    </Typography>
);

const includesQuery = (query: string, ...values: (string | undefined)[]) =>
    !query || values.some((v) => (v || '').toLowerCase().includes(query));

/** Case-insensitive "contains" for a free-text filter; an empty filter matches everything. */
const containsText = (value: string | undefined, filter: string | undefined) =>
    !filter || (value || '').toLowerCase().includes(filter.toLowerCase());

/** Digits only, so "98100 12345", "+91-9810012345" and "9810012345" all match a typed "98100". */
const phoneDigits = (value: string | undefined) => (value ?? '').replace(/\D/g, '');

/**
 * The "Any Number" filter every picker uses (key `anyNumber`): matches when any of the record's numbers (mobile,
 * office phone, phone 3–5, …) contains the typed digits. An empty filter matches everything.
 */
const matchesAnyNumber = (filter: string | undefined, ...numbers: (string | undefined)[]) => {
    const wanted = phoneDigits(filter);
    return !wanted || numbers.some((n) => phoneDigits(n).includes(wanted));
};

/** The "Any Email" filter (key `anyEmail`): any of the record's email addresses contains the typed text. */
const matchesAnyEmail = (filter: string | undefined, emails: readonly { email?: string }[] | undefined) => {
    const wanted = filter?.trim();
    return !wanted || (emails ?? []).some((e) => containsText(e.email, wanted));
};

/** Shared "Any Number" / "Any Email" filter fields: same key, label and wording in every picker. */
const anyNumberFilter = (width: number): LookupFilterField => ({ key: 'anyNumber', label: 'Any Number', type: 'text', width, placeholder: 'Mobile, office or any phone...' });
const anyEmailFilter = (width: number): LookupFilterField => ({ key: 'anyEmail', label: 'Any Email', type: 'text', width, placeholder: 'Any of the email addresses...' });

/** Full name from the user directory, falling back to the stored username. */
const userName = (username: string | undefined) => findCrmUser(username)?.name || username || '';

const yesNoOptions = [
    { value: '', label: 'All' },
    { value: 'No', label: 'No' },
    { value: 'Yes', label: 'Yes' },
];

// ─── Users ────────────────────────────────────────────────────────────────────

export const USER_LOOKUP_PRESET: LookupPreset<CrmUser> = {
    title: 'User Search',
    subtitle: 'Select the user to assign. Click a row to choose it.',
    searchPlaceholder: 'Name or username',
    columns: [
        {
            id: 'name',
            label: 'Name',
            minWidth: 160,
            // Away colleagues stay pickable; the chip says so (out of office until …, on leave).
            render: (u) => (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', minWidth: 0 }}>
                    <PrimaryText>{u.name}</PrimaryText>
                    <UserAwayChip user={u} />
                </Box>
            ),
        },
        { id: 'username', label: 'Username', minWidth: 130 },
        { id: 'department', label: 'Department', minWidth: 110 },
        { id: 'role', label: 'Role', minWidth: 170 },
        { id: 'email', label: 'Email', minWidth: 220 },
    ],
    filterFields: [
        {
            key: 'isGroupUser',
            label: 'Group User',
            type: 'select',
            defaultValue: 'No',
            options: yesNoOptions,
        },
        {
            key: 'department',
            label: 'Department',
            type: 'select',
            defaultValue: '',
            options: [{ value: '', label: 'All' }, ...CRM_USER_DEPARTMENTS.map((d) => ({ value: d, label: d }))],
        },
    ],
    searchPredicate: (u, f, q) => {
        // Only active users can be assigned; there is deliberately no way to list inactive ones.
        if (u.status !== 'Active') return false;
        if (f.isGroupUser && (u.isGroupUser ? 'Yes' : 'No') !== f.isGroupUser) return false;
        if (f.department && u.department !== f.department) return false;
        return includesQuery(q, u.name, u.username, u.email);
    },
};

// ─── Organizations ────────────────────────────────────────────────────────────

const toOptions = (values: readonly string[]) => values.map((v) => ({ value: v, label: v }));

export const ORGANIZATION_LOOKUP_PRESET: LookupPreset<ExtendedOrganization> = {
    title: 'Organization Search',
    subtitle: 'Select an organization. Click a row to choose it.',
    searchPlaceholder: '',
    showSearchBox: false,
    emptyMessage: 'No organizations found matching search criteria',
    columns: [
        { id: 'organizationName', label: 'Name', minWidth: 240, sortable: true, render: (o) => <PrimaryText>{o.organizationName}</PrimaryText> },
        { id: 'customerType', label: 'Customer Type', minWidth: 130, sortable: true },
        { id: 'natureOfBusiness', label: 'Nature of Business', minWidth: 200, sortable: true },
        { id: 'typeOfEntity', label: 'Type of Entity', minWidth: 150, sortable: true },
        { id: 'assignedTo', label: 'User', minWidth: 140, sortable: true, getValue: (o) => userName(o.assignedTo) },
    ],
    filterFields: [
        { key: 'organizationName', label: 'Organization Name', type: 'text', width: 4, placeholder: 'Type organization name...' },
        { key: 'customerType', label: 'Customer Type', type: 'multiselect', width: 4, options: toOptions(CUSTOMER_TYPES) },
        { key: 'natureOfBusiness', label: 'Nature of Business', type: 'multiselect', width: 4, options: toOptions(NATURE_OF_BUSINESS) },
        // Options come from the user directory, which loads after import; OrganizationLookupModal fills them in.
        { key: 'assignedTo', label: 'Assigned to', type: 'multiselect', width: 4, options: [] },
        { key: 'typeOfEntity', label: 'Type of Entity', type: 'multiselect', width: 4, options: toOptions(ENTITY_TYPES) },
    ],
    searchPredicate: (o, f, q) => {
        if (!containsText(o.organizationName, f.organizationName?.trim())) return false;
        const customerTypes = splitMulti(f.customerType);
        if (customerTypes.length && !customerTypes.includes(o.customerType)) return false;
        const natures = splitMulti(f.natureOfBusiness);
        if (natures.length && !natures.includes(o.natureOfBusiness)) return false;
        const entities = splitMulti(f.typeOfEntity);
        if (entities.length && !entities.includes(o.typeOfEntity)) return false;
        const users = splitMulti(f.assignedTo);
        if (users.length && !users.includes(o.assignedTo ?? '')) return false;
        if (q && !includesQuery(q, o.organizationName, o.customerType, o.natureOfBusiness, o.typeOfEntity, userName(o.assignedTo))) return false;
        return true;
    },
    serverSpec: {
        toCriteria: (f) =>
            criteriaOf(({ contains, anyOf }) => {
                contains('organizationName', f.organizationName);
                anyOf('customerType', f.customerType);
                anyOf('natureOfBusiness', f.natureOfBusiness);
                anyOf('typeOfEntity', f.typeOfEntity);
                anyOf('assignedTo', f.assignedTo);
            }),
    },
};

/** Filter order of the partner-only organization picker (Partner Company Search). */
const PARTNER_FILTER_ORDER = ['organizationName', 'natureOfPartner', 'typeOfEntity', 'customerType', 'assignedTo'];

/**
 * The organization picker when it offers partner organizations only (its Customer Type locked to Partner, as for a
 * Partner Company): Nature of Partner, the partner's own kind, takes Nature of Business's place as filter and column.
 */
export function partnerOrganizationPreset(
    preset: LookupPreset<ExtendedOrganization>,
    natureOptions: readonly { value: string; label: string }[],
    natureLabel: (value: string) => string = (v) => v
): LookupPreset<ExtendedOrganization> {
    const filterFields = preset.filterFields.map((f) =>
        f.key === 'natureOfBusiness' ? { key: 'natureOfPartner', label: 'Nature of Partner', type: 'multiselect' as const, width: f.width, options: [...natureOptions] } : f
    );
    const rank = (key: string) => {
        const i = PARTNER_FILTER_ORDER.indexOf(key);
        return i === -1 ? PARTNER_FILTER_ORDER.length : i;
    };
    return {
        ...preset,
        // Partner pickers lay their filters out in their own order (stable sort: unlisted filters keep theirs, last).
        filterFields: [...filterFields].sort((a, b) => rank(a.key) - rank(b.key)),
        columns: preset.columns.map((c) =>
            c.id === 'natureOfBusiness'
                ? { id: 'natureOfPartner', label: 'Nature of Partner', minWidth: c.minWidth, sortable: true, getValue: (o: ExtendedOrganization) => natureLabel(o.natureOfPartner ?? '') }
                : c
        ),
        searchPredicate: (o, f, q) => {
            const natures = splitMulti(f.natureOfPartner);
            if (natures.length && !natures.includes(o.natureOfPartner ?? '')) return false;
            if (q && !includesQuery(q, o.organizationName, o.customerType, natureLabel(o.natureOfPartner ?? ''), o.typeOfEntity, userName(o.assignedTo))) return false;
            return preset.searchPredicate(o, { ...f, natureOfBusiness: '' }, '');
        },
        serverSpec: preset.serverSpec && {
            ...preset.serverSpec,
            toCriteria: (f) => {
                const criteria = preset.serverSpec!.toCriteria({ ...f, natureOfBusiness: '' });
                const natures = splitMulti(f.natureOfPartner);
                return natures.length ? { conditions: { ...criteria.conditions, natureOfPartner: { op: 'in', values: natures } } } : criteria;
            },
        },
    };
}

// ─── Contacts ─────────────────────────────────────────────────────────────────

/** A contact row in the picker: the contact plus its organization's Customer Type (looked up by the modal). */
export type ContactLookupRow = Contact & { customerType: string };

/** Mobile number with call / SMS / WhatsApp shortcuts (call and SMS hidden when the contact is on Do Not Call). */
function ContactMobileCell({ contact }: { contact: Contact }) {
    if (!contact.mobile) return <>-</>;
    const actions = [
        ...(contact.doNotCall
            ? []
            : [
                  { label: 'Call', href: telHref(contact.mobile), icon: <PhoneInTalkOutlinedIcon sx={{ fontSize: 14 }} />, color: 'var(--crm-text-blue-600)' },
                  { label: 'Send SMS', href: smsHref(contact.mobile), icon: <SmsOutlinedIcon sx={{ fontSize: 14 }} />, color: 'var(--crm-violet-600)' },
              ]),
        { label: 'WhatsApp', href: whatsappHref(contact.mobile), icon: <WhatsAppIcon sx={{ fontSize: 14 }} />, color: 'var(--mui-palette-success-main)', external: true },
    ].filter((a) => a.href);
    return (
        <Box>
            <Box sx={{ display: 'flex', gap: 0.5, mb: 0.3 }}>
                {actions.map((a) => (
                    <Tooltip key={a.label} title={a.label}>
                        <IconButton
                            component="a"
                            href={a.href}
                            aria-label={`${a.label} ${contact.name}`}
                            size="small"
                            // A shortcut, not a pick: don't select the row.
                            onClick={(e: React.MouseEvent) => e.stopPropagation()}
                            onKeyDown={(e: React.KeyboardEvent) => e.stopPropagation()}
                            {...('external' in a && a.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                            sx={{ width: 24, height: 24, color: a.color, border: '1px solid var(--mui-palette-border-main)', borderRadius: '6px' }}
                        >
                            {a.icon}
                        </IconButton>
                    </Tooltip>
                ))}
            </Box>
            <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-600)' }}>{contact.mobile}</Typography>
        </Box>
    );
}

export const CONTACT_LOOKUP_PRESET: LookupPreset<ContactLookupRow> = {
    title: 'Contact Search',
    subtitle: 'Select a contact. Click a row to choose it.',
    searchPlaceholder: '',
    showSearchBox: false,
    emptyMessage: 'No contacts found matching search criteria',
    columns: [
        { id: 'name', label: 'Name', minWidth: 160, sortable: true, render: (c) => <PrimaryText>{c.name}</PrimaryText> },
        { id: 'organizationName', label: 'Organization Name', minWidth: 190, sortable: true },
        { id: 'customerType', label: 'Customer Type', minWidth: 120, sortable: true },
        { id: 'mobile', label: 'Mobile', minWidth: 130, sortable: true, render: (c) => <ContactMobileCell contact={c} /> },
        { id: 'officePhone', label: 'Office Phone', minWidth: 120, sortable: true },
        { id: 'leftJob', label: 'Left Job', minWidth: 80, sortable: true },
        { id: 'assignedTo', label: 'Assigned to', minWidth: 140, sortable: true, getValue: (c) => userName(c.assignedTo) },
    ],
    filterFields: [
        { key: 'name', label: 'Name', type: 'text', width: 4, placeholder: 'Contact name...' },
        anyNumberFilter(4),
        { key: 'leftJob', label: 'Left Job', type: 'multiselect', width: 4, options: toOptions(['No', 'Yes']) },
        anyEmailFilter(4),
        { key: 'organizationName', label: 'Organization Name', type: 'text', width: 4, placeholder: 'Organization...' },
        // Options come from the user directory, which loads after import; ContactLookupModal fills them in.
        { key: 'assignedTo', label: 'Assigned to', type: 'multiselect', width: 4, options: [] },
    ],
    searchPredicate: (c, f) => {
        if (!containsText(c.name, f.name?.trim())) return false;
        // Mobile, Office Phone and Phone 3–5.
        if (!matchesAnyNumber(f.anyNumber, c.mobile, c.officePhone, c.phone3, c.phone4, c.phone5)) return false;
        if (!containsText(c.organizationName, f.organizationName?.trim())) return false;
        if (!matchesAnyEmail(f.anyEmail, c.emailAddress)) return false;
        const leftJob = splitMulti(f.leftJob);
        if (leftJob.length && !leftJob.includes(c.leftJob)) return false;
        const owners = splitMulti(f.assignedTo);
        if (owners.length && !owners.includes(c.assignedTo)) return false;
        return true;
    },
    serverSpec: {
        toCriteria: (f) =>
            criteriaOf(({ contains, anyOf }) => {
                contains('name', f.name);
                contains('anyNumber', f.anyNumber);
                contains('organizationName', f.organizationName);
                contains('anyEmail', f.anyEmail);
                anyOf('leftJob', f.leftJob);
                anyOf('assignedTo', f.assignedTo);
            }),
        // The organization's Customer Type comes with each row (`organizationCustomerType`).
        sortBy: { customerType: 'organizationCustomerType' },
    },
};

/**
 * Contact pickers offer only contacts still in their job: the Contact Search popup's Left Job filter is fixed at No
 * (shown locked, kept by Clear), and type-ahead suggestions leave out contacts who left (`isPickableContact`).
 */
export const CONTACT_LOCKED_FILTERS: LookupFilterValues = { leftJob: 'No' };

/**
 * The Contact Search popup's locked filters for a form tied to an organization (CRM-244): only that organization's
 * contacts, with its Organization Name filter shown locked. Undefined while the form has no organization, so the
 * popup lists every contact still in their job.
 */
export const organizationContactLookupFilters = (organizationName: string | null | undefined): LookupFilterValues | undefined => {
    const org = organizationName?.trim();
    return org ? { organizationName: org } : undefined;
};

/** Whether a contact picker may offer this contact: anyone whose Left Job isn't Yes (see CONTACT_LOCKED_FILTERS). */
export const isPickableContact = (contact: Pick<Contact, 'leftJob'>): boolean => contact.leftJob !== 'Yes';

/** The contacts with those still in their job first, so a name shared with someone who left resolves to the one offered. */
export const currentContactsFirst = <C extends Pick<Contact, 'leftJob'>>(contacts: readonly C[]): C[] => [
    ...contacts.filter(isPickableContact),
    ...contacts.filter((c) => !isPickableContact(c)),
];

// ─── Opportunities ────────────────────────────────────────────────────────────

export const OPPORTUNITY_LOOKUP_PRESET: LookupPreset<Opportunity> = {
    title: 'Opportunity Search',
    subtitle: 'Select an opportunity. Click a row to choose it.',
    searchPlaceholder: 'Name, organization, contact or number',
    emptyMessage: 'No opportunities found matching search criteria',
    columns: [
        // Only while opportunity numbers are shown (OpportunityLookupModal drops it otherwise).
        { id: 'opportunityCode', label: 'Number', minWidth: 120, sortable: true },
        { id: 'opportunityName', label: 'Name', minWidth: 220, sortable: true, getValue: opportunityLabel, render: (o) => <PrimaryText>{opportunityLabel(o)}</PrimaryText> },
        { id: 'organizationName', label: 'Organization', minWidth: 200, sortable: true },
        { id: 'contact', label: 'Contact', minWidth: 150, sortable: true },
        { id: 'salesStage', label: 'Sales Stage', minWidth: 140, sortable: true },
        { id: 'assignedTo', label: 'Assigned to', minWidth: 140, sortable: true, getValue: (o) => userName(o.assignedTo) },
    ],
    filterFields: [
        { key: 'organizationName', label: 'Organization Name', type: 'text', width: 4, placeholder: 'Organization...' },
        // Options come from the form configuration and the user directory; OpportunityLookupModal fills them in.
        { key: 'salesStage', label: 'Sales Stage', type: 'multiselect', width: 4, options: [] },
        { key: 'assignedTo', label: 'Assigned to', type: 'multiselect', width: 4, options: [] },
    ],
    searchPredicate: (o, f, q) => {
        if (!containsText(o.organizationName, f.organizationName?.trim())) return false;
        const stages = splitMulti(f.salesStage);
        if (stages.length && !stages.includes(o.salesStage)) return false;
        const owners = splitMulti(f.assignedTo);
        if (owners.length && !owners.includes(o.assignedTo)) return false;
        return includesQuery(q, opportunityLabel(o), o.organizationName, o.contact, o.opportunityCode);
    },
    // The search box goes to the list's own search (name, organization, contact, number…).
    serverSpec: {
        toCriteria: (f) =>
            criteriaOf(({ contains, anyOf }) => {
                contains('organizationName', f.organizationName);
                anyOf('salesStage', f.salesStage);
                anyOf('assignedTo', f.assignedTo);
            }),
    },
};

// ─── Nature of Call ───────────────────────────────────────────────────────────

const CALL_PRIORITY_COLORS: Record<NatureOfCallItem['priority'], { color: string; bg: string; border: string }> = {
    High: { color: 'var(--mui-palette-error-main)', bg: 'var(--mui-palette-error-soft)', border: 'var(--mui-palette-error-softBorder)' },
    Medium: { color: 'var(--mui-palette-warning-main)', bg: 'var(--mui-palette-warning-soft)', border: 'var(--mui-palette-warning-softBorder)' },
    Low: { color: 'var(--crm-text-blue-600)', bg: 'var(--mui-palette-primary-soft)', border: 'var(--mui-palette-primary-softBorder)' },
};

export const NATURE_OF_CALL_LOOKUP_PRESET: LookupPreset<NatureOfCallItem> = {
    title: 'Search Nature of Calls',
    subtitle: 'Select the nature of call. Click a row to choose it.',
    searchPlaceholder: 'Search call name...',
    columns: [
        { id: 'name', label: 'Name', minWidth: 260, render: (n) => <PrimaryText>{n.name}</PrimaryText> },
        {
            id: 'priority',
            label: 'Priority of Call',
            minWidth: 140,
            render: (n) => {
                const c = CALL_PRIORITY_COLORS[n.priority];
                return (
                    <Box
                        component="span"
                        sx={{ px: 1, py: 0.3, borderRadius: '6px', fontSize: '0.74rem', fontWeight: 700, color: c.color, backgroundColor: c.bg, border: `1px solid ${c.border}` }}
                    >
                        {n.priority}
                    </Box>
                );
            },
        },
    ],
    filterFields: [
        {
            key: 'priority',
            label: 'Priority',
            type: 'select',
            defaultValue: '',
            options: [
                { value: '', label: 'All' },
                { value: 'High', label: 'High' },
                { value: 'Medium', label: 'Medium' },
                { value: 'Low', label: 'Low' },
            ],
        },
    ],
    searchPredicate: (n, f, q) => {
        if (f.priority && n.priority !== f.priority) return false;
        return includesQuery(q, n.name);
    },
};

// ─── Partner Companies ────────────────────────────────────────────────────────

export const PARTNER_COMPANY_LOOKUP_PRESET: LookupPreset<PartnerCompany> = {
    title: 'Partner Company Search',
    subtitle: 'Select a partner company. Click a row to choose it.',
    searchPlaceholder: '',
    showSearchBox: false,
    columns: [
        { id: 'partnerName', label: 'Partner Name', minWidth: 180, sortable: true, render: (p) => <PrimaryText>{p.partnerName}</PrimaryText> },
        { id: 'natureOfPartner', label: 'Nature of Partner', minWidth: 170, sortable: true },
        { id: 'officePhone', label: 'Office Phone', minWidth: 120, sortable: true },
        { id: 'email', label: 'Email Address', minWidth: 200 },
        { id: 'city', label: 'City', minWidth: 110, sortable: true },
        {
            id: 'billingCountry',
            label: 'Billing Country',
            minWidth: 120,
            sortable: true,
            getValue: (p) => getCountryNameByCode(p.billingCountry) || p.billingCountry || '',
        },
        { id: 'assignedTo', label: 'Assigned to', minWidth: 140, sortable: true, getValue: (p) => userName(p.assignedTo) },
        { id: 'createdAt', label: 'Date Created', minWidth: 140, sortable: true, getValue: (p) => (p.createdAt ? formatDateTime(p.createdAt) : '-') },
    ],
    filterFields: [
        { key: 'partnerName', label: 'Partner Name', type: 'text', width: 4, placeholder: 'Search partner name...' },
        anyNumberFilter(4),
        { key: 'city', label: 'City', type: 'text', width: 4, placeholder: 'e.g. Delhi, Karnal...' },
        // Options depend on master data that loads after import; PartnerCompanyLookupModal fills them in.
        { key: 'natureOfPartner', label: 'Nature of Partner', type: 'multiselect', width: 6, options: [] },
        { key: 'assignedTo', label: 'Assigned to', type: 'multiselect', width: 6, options: [] },
    ],
    searchPredicate: (p, f) => {
        if (!containsText(p.partnerName, f.partnerName?.trim())) return false;
        // A partner company has one number, its Office Phone.
        if (!matchesAnyNumber(f.anyNumber, p.officePhone)) return false;
        if (!containsText(p.city, f.city?.trim())) return false;
        const natures = splitMulti(f.natureOfPartner);
        if (natures.length && !natures.includes(p.natureOfPartner)) return false;
        const owners = splitMulti(f.assignedTo);
        if (owners.length && !owners.includes(p.assignedTo)) return false;
        return true;
    },
};

export const PARTNER_COMPANY_CONTACT_LOOKUP_PRESET: LookupPreset<PartnerCompanyContact> = {
    title: 'Partner Company Contact Search',
    subtitle: 'Select a partner contact. Click a row to choose it.',
    searchPlaceholder: 'Name, mobile or email',
    columns: [
        { id: 'name', label: 'Name', minWidth: 160, render: (c) => <PrimaryText>{c.name}</PrimaryText> },
        { id: 'designation', label: 'Designation', minWidth: 140 },
        { id: 'partnerCompany', label: 'Partner Company', minWidth: 160 },
        { id: 'mobile', label: 'Mobile', minWidth: 110 },
        { id: 'officePhone', label: 'Office Phone', minWidth: 110 },
        { id: 'email', label: 'Email Address', minWidth: 210 },
        { id: 'location', label: 'Location', minWidth: 100 },
    ],
    filterFields: [{ key: 'partnerCompany', label: 'Partner Company', type: 'text', width: 3 }],
    searchPredicate: (c, f, q) => {
        if (!containsText(c.partnerCompany, f.partnerCompany)) return false;
        return includesQuery(q, c.name, c.mobile, c.officePhone, c.email);
    },
};

// ─── Referrals (Referred By) ──────────────────────────────────────────────────

const primaryEmail = (r: Referral) => (r.emailAddress?.find((e) => e.isPrimary) ?? r.emailAddress?.[0])?.email ?? '';

/** Referred By picker: lists the Active referrals (ReferralLookupModal passes only those). */
export const REFERRAL_LOOKUP_PRESET: LookupPreset<Referral> = {
    title: 'Referral Search',
    subtitle: 'Select an active referral. Click a row to choose it.',
    searchPlaceholder: '',
    // Searched by its filters only: Name, Any Number, Any Email.
    showSearchBox: false,
    emptyMessage: 'No referrals found matching search criteria',
    columns: [
        { id: 'name', label: 'Name', minWidth: 170, sortable: true, render: (r) => <PrimaryText>{r.name}</PrimaryText> },
        { id: 'companyName', label: 'Company Name', minWidth: 180, sortable: true },
        { id: 'mobile', label: 'Mobile', minWidth: 120, sortable: true },
        { id: 'email', label: 'Email Address', minWidth: 200, getValue: primaryEmail },
        { id: 'designation', label: 'Designation', minWidth: 130, sortable: true },
        { id: 'assignedTo', label: 'Assigned to', minWidth: 140, sortable: true, getValue: (r) => userName(r.assignedTo) },
    ],
    filterFields: [
        { key: 'name', label: 'Name', type: 'text', width: 4, placeholder: 'Search referral name...' },
        anyNumberFilter(4),
        anyEmailFilter(4),
    ],
    searchPredicate: (r, f) => {
        if (!containsText(r.name, f.name?.trim())) return false;
        if (!matchesAnyNumber(f.anyNumber, r.mobile, r.officePhone)) return false;
        return matchesAnyEmail(f.anyEmail, r.emailAddress);
    },
    serverSpec: {
        toCriteria: (f) =>
            criteriaOf(({ contains }) => {
                contains('name', f.name);
                contains('anyNumber', f.anyNumber);
                contains('anyEmail', f.anyEmail);
            }),
        // Referred By offers Active referrals only.
        pill: 'active',
        sortBy: { email: null },
    },
};

// ─── Products (line items) ────────────────────────────────────────────────────

/** A product's MRP as the catalog shows it (₹27,000.00, company number grouping); empty when it has none. */
export function formatProductMrp(mrp: string | number | undefined): string {
    const n = Number(mrp);
    return mrp === '' || mrp === undefined || !Number.isFinite(n) ? '' : fmtMoney(n);
}

export const PRODUCT_LOOKUP_PRESET: LookupPreset<Product> = {
    title: 'Product Catalog',
    subtitle: 'Search by product category or product name. Click a row to add it to the line.',
    searchPlaceholder: '',
    showSearchBox: false,
    emptyMessage: 'No products found matching search criteria',
    columns: [
        { id: 'productName', label: 'Name', minWidth: 240, sortable: true, render: (p) => <PrimaryText>{p.productName}</PrimaryText> },
        { id: 'productCategory', label: 'Product Category', minWidth: 150, sortable: true },
        { id: 'hsnCode', label: 'HSN Code', minWidth: 100, sortable: true },
        { id: 'mrp', label: 'MRP', minWidth: 120, align: 'right', sortable: true, getValue: (p) => formatProductMrp(p.mrp) },
        {
            id: 'description',
            label: 'Description',
            minWidth: 220,
            render: (p) => (
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                    {p.description}
                </Typography>
            ),
        },
    ],
    filterFields: [
        // Options are the categories of the loaded products; ProductLookupModal fills them in.
        // One category at a time ("All" shows every category).
        { key: 'productCategory', label: 'Product Category', type: 'select', width: 6, defaultValue: '', options: [] },
        { key: 'productName', label: 'Product Name', type: 'text', width: 6, placeholder: 'Type product name...' },
    ],
    searchPredicate: (p, f) => {
        if (f.productCategory && p.productCategory !== f.productCategory) return false;
        return containsText(p.productName, f.productName?.trim());
    },
    serverSpec: {
        toCriteria: (f) =>
            criteriaOf(({ contains, anyOf }) => {
                anyOf('productCategory', f.productCategory);
                contains('productName', f.productName);
            }),
        // The catalog offers Active products only (status is never empty on the server).
        pill: 'status:Active',
        sortBy: { description: null },
    },
};
