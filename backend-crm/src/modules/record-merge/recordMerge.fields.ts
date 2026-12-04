import { HttpError } from '../../utils/httpError.js';
import { normaliseFor } from '../duplicates/match/normalise.js';
import type { ModuleFieldConfig } from '../form-configs/customFieldValidator.js';
import type { MergeModule } from './recordMerge.modules.js';

/**
 * Field picking of a record merge (admin plan DAT-02, system-design §3.12). Pure, unit tested in
 * recordMerge.fields.test.ts. The client says which record each field or group comes from; the server writes only
 * stored values (phone slots excepted, and those must equal a number one of the two records holds). Keys are the DTO
 * keys of `toLeadDto` / `toContactDto` / `toOrganizationDto`; custom fields are `customFields.<key>`.
 */

export type MergeSide = 'survivor' | 'loser';
export type Dto = Record<string, unknown>;

/** A blocker (400 MERGE_NOT_ALLOWED) or a warning shown before the merge. */
export interface MergeIssue {
    code: string;
    message: string;
    field?: string;
}

export interface FieldGroup {
    key: string;
    label: string;
    /** DTO keys picked together. */
    keys: readonly string[];
}

export const CUSTOM_PREFIX = 'customFields.';

/** Keys no merge picks: identity, bookkeeping and system-set columns, and keys decided by a rule. */
const COMMON_NEVER = [
    'id',
    'createdAt',
    'createdBy',
    'updatedAt',
    'updatedBy',
    'isDeleted',
    'deletedAt',
    'mergedIntoId',
    'mergedAt',
    'mergedBy',
    'nameKey',
    'tradeNameKey',
    'customFields',
];

export const NEVER_PICK: Record<MergeModule, ReadonlySet<string>> = {
    leads: new Set([
        ...COMMON_NEVER,
        'leadCode',
        // Status is never written by a merge (a converted lead survives as it is; `assertStatusTransition` never runs).
        'status',
        // The Rating is set by the system, never on a form: the survivor's stays.
        'rating',
        'ratingReason',
        'unansweredCalls',
        'ratingAgeingFrom',
        'ratingAgeingJson',
        // The follow-up block is decided by rule (the open follow-up activities, system-design §3.12).
        'followupType',
        'nextFollowupDate',
        'nextFollowupTime',
        'convertedAt',
        'convertedBy',
        'convertedOrganizationId',
        'convertedContactId',
        'convertedOpportunityId',
        // Always the organization name (read-only in the form, `toLeadData`).
        'mailingName',
    ]),
    contacts: new Set([...COMMON_NEVER, 'contactCode', 'isPrimaryContact']),
    organizations: new Set([
        ...COMMON_NEVER,
        'accountCode',
        // Follows `memberOf`.
        'parentOrganizationId',
        // Viewer flags, not stored.
        'isMyAccount',
        'isRecentlyViewed',
        // Written from the address (`toOrganizationData`): they move with their address group.
        'billingStreet',
        'shippingStreet',
    ]),
};

/** Value groups: picked whole, because the write path derives one from the other (a half pick would be rewritten). */
export const VALUE_GROUPS: Record<MergeModule, readonly FieldGroup[]> = {
    leads: [
        { key: 'lastResponse', label: 'Last response', keys: ['customerResponse', 'remarks'] },
        { key: 'leadSource', label: 'Lead source', keys: ['leadSource', 'referredBy', 'referredById', 'partnerCompany'] },
        { key: 'gst', label: 'GST registration', keys: ['registrationType', 'gstNumber'] },
    ],
    contacts: [{ key: 'organization', label: 'Organization', keys: ['organizationId', 'organizationName'] }],
    organizations: [
        { key: 'gst', label: 'GST registration', keys: ['registrationType', 'gstNumber'] },
        { key: 'accountStatus', label: 'Account status', keys: ['accountStatus', 'inactivityReason'] },
        { key: 'partnerType', label: 'Customer type', keys: ['customerType', 'natureOfPartner'] },
        { key: 'verification', label: 'Verification', keys: ['accountVerified', 'verifiedAt', 'verifiedBy'] },
        { key: 'bank', label: 'Bank details', keys: ['accountName', 'bankName', 'ifscCode', 'accountNo', 'typeOfAccount', 'bankAddress'] },
    ],
};

/** Address groups: an address is never half from one record. DTO keys only (city ids and `*Street` follow). */
export const ADDRESS_GROUPS: Record<MergeModule, readonly FieldGroup[]> = {
    leads: [
        { key: 'address.primary', label: 'Billing address', keys: ['primaryAddress', 'primaryCity', 'primaryState', 'primaryPostalCode', 'primaryCountry', 'primaryLatitude'] },
        {
            key: 'address.other',
            label: 'Shipping address',
            keys: ['otherAddress', 'otherCity', 'otherState', 'otherPostalCode', 'otherCountry', 'otherLongitude', 'copyAddressFromLeft'],
        },
    ],
    contacts: [],
    organizations: [
        {
            key: 'address.billing',
            label: 'Billing address',
            keys: ['billingAddress', 'billingCity', 'billingState', 'billingPostalCode', 'billingCountry', 'billingLatitude'],
        },
        {
            key: 'address.shipping',
            label: 'Shipping address',
            keys: ['shippingAddress', 'shippingCity', 'shippingState', 'shippingPostalCode', 'shippingCountry', 'shippingLongitude', 'copyAddressFromBilling'],
        },
    ],
};

/** Every group of a module, addresses first. */
export const groupsOf = (module: MergeModule): readonly FieldGroup[] => [...ADDRESS_GROUPS[module], ...VALUE_GROUPS[module]];

/** The copy flags: the "other" group copies the "primary" one when its flag is set (`toLeadData` / `toOrganizationData`). */
const COPY_FLAGS: Partial<Record<MergeModule, { flag: string; from: string; to: string }>> = {
    leads: { flag: 'copyAddressFromLeft', from: 'address.primary', to: 'address.other' },
    organizations: { flag: 'copyAddressFromBilling', from: 'address.billing', to: 'address.shipping' },
};

export interface PhoneSlotDef {
    key: string;
    label: string;
    required: boolean;
}

/** Phone slots. Organizations have no phone columns. */
export const PHONE_SLOTS: Record<MergeModule, readonly PhoneSlotDef[]> = {
    leads: [
        { key: 'mobile', label: 'Mobile', required: false },
        { key: 'otherPhone', label: 'Other Phone', required: false },
    ],
    contacts: [
        { key: 'mobile', label: 'Mobile', required: true },
        { key: 'officePhone', label: 'Office Phone', required: false },
        { key: 'phone3', label: 'Phone 3', required: false },
        { key: 'phone4', label: 'Phone 4', required: false },
        { key: 'phone5', label: 'Phone 5', required: false },
    ],
    organizations: [],
};

/** The DTO key of a module's email list. */
export const EMAIL_KEY: Record<MergeModule, string> = { leads: 'emailAddress', contacts: 'emailAddress', organizations: 'corporateEmails' };

/** The name a module's record is labelled with (the survivor's final label is written on moved rows). */
export const LABEL_KEY: Record<MergeModule, string> = { leads: 'name', contacts: 'name', organizations: 'organizationName' };
export const CODE_KEY: Record<MergeModule, string> = { leads: 'leadCode', contacts: 'contactCode', organizations: 'accountCode' };

// ── Values ───────────────────────────────────────────────────────────────────

/** Blank: undefined, null, '', an empty list or object, or false (a switch that is off holds nothing). */
export function isBlank(value: unknown): boolean {
    if (value === undefined || value === null || value === false) return true;
    if (typeof value === 'string') return value.trim() === '';
    if (Array.isArray(value)) return value.length === 0;
    if (typeof value === 'object') return Object.keys(value as object).length === 0;
    return false;
}

/** JSON with object keys sorted, blanks as null, so two values compare equal whatever their spelling. */
export function canonical(value: unknown): string {
    const norm = (v: unknown): unknown => {
        if (v === undefined || v === null || v === '') return null;
        if (Array.isArray(v)) return v.map(norm);
        if (typeof v === 'object') {
            return Object.fromEntries(
                Object.keys(v as object)
                    .sort()
                    .map((k) => [k, norm((v as Record<string, unknown>)[k])]),
            );
        }
        return v;
    };
    return JSON.stringify(norm(value));
}

export const sameValue = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);

/** Country codes the mapper defaults to `IN`, and copy flags, don't make an address "filled". */
const isAddressFiller = (key: string) => /Country$/.test(key) || key === 'copyAddressFromLeft' || key === 'copyAddressFromBilling';

function groupBlank(group: FieldGroup, dto: Dto): boolean {
    const address = group.key.startsWith('address.');
    return group.keys.every((key) => (address && isAddressFiller(key)) || isBlank(dto[key]));
}

const customValue = (dto: Dto, key: string): unknown => ((dto.customFields ?? {}) as Record<string, unknown>)[key];

/** A pickable key's value on a record (`customFields.<key>` included). */
export function valueOf(dto: Dto, key: string): unknown {
    return key.startsWith(CUSTOM_PREFIX) ? customValue(dto, key.slice(CUSTOM_PREFIX.length)) : dto[key];
}

// ── Fields ───────────────────────────────────────────────────────────────────

export interface MergeField {
    key: string;
    label: string;
    type: string;
    section: string;
    group?: string;
    survivorValue: unknown;
    loserValue: unknown;
    differs: boolean;
    pickable: boolean;
    reason?: string;
}

export interface MergeGroupDto {
    key: string;
    label: string;
    keys: string[];
    differs: boolean;
}

const humanize = (key: string) =>
    key
        .replace(/^customFields\./, '')
        .replace(/[_-]+/g, ' ')
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/^./, (c) => c.toUpperCase());

/** The group a DTO key belongs to, if any. */
export function groupOfKey(module: MergeModule, key: string): FieldGroup | undefined {
    return groupsOf(module).find((group) => group.keys.includes(key));
}

const phoneKeys = (module: MergeModule) => new Set(PHONE_SLOTS[module].map((slot) => slot.key));

/** Whether a DTO key is picked as a field (not never-picked, not an email list, phone slot or bookkeeping). */
function isFieldKey(module: MergeModule, key: string): boolean {
    return !NEVER_PICK[module].has(key) && key !== EMAIL_KEY[module] && !phoneKeys(module).has(key);
}

/**
 * The fields of the compare table: the records' built-in fields (labelled and sectioned from the module's form
 * configuration), then every custom field either record holds or the form shows, minus `NEVER_PICK`, the email list and
 * the phone slots (picked separately).
 */
export function mergeableFields(module: MergeModule, config: Pick<ModuleFieldConfig, 'fields'> | null, survivor: Dto, loser: Dto): MergeField[] {
    const defs = new Map((config?.fields ?? []).map((field) => [field.isSystem ? field.fieldKey : `${CUSTOM_PREFIX}${field.fieldKey}`, field]));
    const out: MergeField[] = [];
    const builtIn = [...new Set([...Object.keys(survivor), ...Object.keys(loser)])].filter((key) => isFieldKey(module, key));
    for (const key of builtIn) {
        const def = defs.get(key);
        const group = groupOfKey(module, key);
        out.push({
            key,
            label: def?.label ?? humanize(key),
            type: def?.fieldType ?? (typeof (survivor[key] ?? loser[key]) === 'boolean' ? 'checkbox' : 'text'),
            section: def?.sectionLabel ?? group?.label ?? 'Other',
            ...(group ? { group: group.key } : {}),
            survivorValue: survivor[key] ?? null,
            loserValue: loser[key] ?? null,
            differs: !sameValue(survivor[key], loser[key]),
            pickable: true,
        });
    }
    const customKeys = new Set<string>();
    for (const field of config?.fields ?? []) if (!field.isSystem && field.isActive) customKeys.add(field.fieldKey);
    for (const dto of [survivor, loser]) for (const key of Object.keys((dto.customFields ?? {}) as object)) customKeys.add(key);
    for (const custom of customKeys) {
        const key = `${CUSTOM_PREFIX}${custom}`;
        const def = defs.get(key);
        // A key no field defines any more is dropped by the save (`checkModulePayload`): nothing to pick.
        if (config && !def) continue;
        const s = customValue(survivor, custom);
        const l = customValue(loser, custom);
        out.push({
            key,
            label: def?.label ?? humanize(custom),
            type: def?.fieldType ?? 'text',
            section: def?.sectionLabel ?? 'Custom fields',
            survivorValue: s ?? null,
            loserValue: l ?? null,
            differs: !sameValue(s, l),
            pickable: def ? def.isActive : true,
            ...(def && !def.isActive ? { reason: 'Archived field: the survivor keeps its value.' } : {}),
        });
    }
    return out;
}

/** The groups with whether the two records differ on any of their keys. */
export function groupDtos(module: MergeModule, survivor: Dto, loser: Dto): MergeGroupDto[] {
    return groupsOf(module).map((group) => ({
        key: group.key,
        label: group.label,
        keys: [...group.keys],
        differs: group.keys.some((key) => !sameValue(survivor[key], loser[key])),
    }));
}

/**
 * The default pick of every field and group: the survivor's value, or the loser's when the survivor's is blank (a group:
 * when every key of it is blank on the survivor). `doNotCall` is the survivor's or the loser's "do not call" (never lost
 * by default); organization `mailingName` / `tradeName` follow the `organizationName` pick.
 */
export function defaultPicks(module: MergeModule, fields: readonly MergeField[], survivor: Dto, loser: Dto): Record<string, MergeSide> {
    const picks: Record<string, MergeSide> = {};
    for (const field of fields) {
        if (field.group || !field.pickable) continue;
        picks[field.key] = isBlank(field.survivorValue) && !isBlank(field.loserValue) ? 'loser' : 'survivor';
    }
    for (const group of groupsOf(module)) {
        picks[group.key] = groupBlank(group, survivor) && !groupBlank(group, loser) ? 'loser' : 'survivor';
    }
    if (module === 'contacts' && 'doNotCall' in picks) picks.doNotCall = survivor.doNotCall === true || loser.doNotCall !== true ? 'survivor' : 'loser';
    if (module === 'organizations' && picks.organizationName) {
        if ('mailingName' in picks) picks.mailingName = picks.organizationName;
        if ('tradeName' in picks) picks.tradeName = picks.organizationName;
    }
    return picks;
}

/**
 * Checks the request's picks: every key must be a field key, a group key or `customFields.<key>`; a key inside a group
 * must be picked through its group; never-picked keys are refused. 400 with every problem.
 */
export function assertPicks(module: MergeModule, picks: Record<string, MergeSide>, fields: readonly MergeField[]): void {
    const known = new Map(fields.map((field) => [field.key, field]));
    const groups = new Set(groupsOf(module).map((group) => group.key));
    const issues: { message: string; path: string[] }[] = [];
    for (const key of Object.keys(picks)) {
        if (groups.has(key)) continue;
        const field = known.get(key);
        if (field?.group) issues.push({ message: `Pick "${field.label}" with its group (${field.group}).`, path: ['picks', key] });
        else if (field && !field.pickable) issues.push({ message: `${field.label} can't be picked.`, path: ['picks', key] });
        else if (!field) issues.push({ message: NEVER_PICK[module].has(key) ? `${key} is never picked: the merge decides it.` : `${key} is not a field of this record.`, path: ['picks', key] });
    }
    if (issues.length > 0) throw new HttpError(issues[0].message, 400, { code: 'VALIDATION_ERROR', errors: issues });
}

// ── Phones ───────────────────────────────────────────────────────────────────

export interface PhoneOption {
    value: string;
    display: string;
    from: MergeSide;
}

/** A number's match key: its E.164 form when it parses, else the trimmed text. */
export function phoneKey(value: string): string {
    return normaliseFor('phone', value)[0] ?? value.trim();
}

const phoneText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/**
 * The distinct numbers of both records (survivor first), de-duplicated by match key so `9811234567` and `+919811234567`
 * are one option; the E.164 spelling wins when one record stores it.
 */
export function phoneOptions(module: MergeModule, survivor: Dto, loser: Dto): PhoneOption[] {
    const byKey = new Map<string, PhoneOption>();
    for (const [dto, from] of [
        [survivor, 'survivor'],
        [loser, 'loser'],
    ] as const) {
        for (const slot of PHONE_SLOTS[module]) {
            const value = phoneText(dto[slot.key]);
            if (!value) continue;
            const key = phoneKey(value);
            const seen = byKey.get(key);
            if (!seen) byKey.set(key, { value, display: value, from });
            else if (!seen.value.startsWith('+') && value.startsWith('+')) byKey.set(key, { ...seen, value, display: value });
        }
    }
    return [...byKey.values()];
}

/** Default slots: the survivor keeps its numbers; its empty slots take the loser's numbers not present yet, in order. */
export function defaultPhones(module: MergeModule, survivor: Dto, loser: Dto): Record<string, string | null> {
    const options = phoneOptions(module, survivor, loser);
    const optionOf = (value: string) => options.find((o) => phoneKey(o.value) === phoneKey(value))?.value ?? value;
    const slots: Record<string, string | null> = {};
    const used = new Set<string>();
    for (const slot of PHONE_SLOTS[module]) {
        const value = phoneText(survivor[slot.key]);
        slots[slot.key] = value && !used.has(phoneKey(value)) ? optionOf(value) : null;
        if (value) used.add(phoneKey(value));
    }
    const pending = PHONE_SLOTS[module].map((slot) => phoneText(loser[slot.key])).filter((value) => value && !used.has(phoneKey(value)));
    for (const slot of PHONE_SLOTS[module]) {
        if (slots[slot.key] !== null) continue;
        const next = pending.shift();
        if (!next) break;
        used.add(phoneKey(next));
        slots[slot.key] = optionOf(next);
    }
    return slots;
}

/**
 * The phone slots to store: the request's (missing slots take their default), each one of the options or null, no
 * number twice, required slots filled. Returns the slots and a warning per number of the loser that ends up nowhere.
 */
export function resolvePhones(
    module: MergeModule,
    survivor: Dto,
    loser: Dto,
    requested: Partial<Record<string, string | null>> | undefined,
): { slots: Record<string, string | null>; warnings: MergeIssue[] } {
    const slotsDef = PHONE_SLOTS[module];
    if (slotsDef.length === 0) return { slots: {}, warnings: [] };
    const options = phoneOptions(module, survivor, loser);
    const defaults = defaultPhones(module, survivor, loser);
    const issues: { message: string; path: string[] }[] = [];
    const known = new Set(slotsDef.map((slot) => slot.key));
    for (const key of Object.keys(requested ?? {})) if (!known.has(key)) issues.push({ message: `${key} is not a phone slot.`, path: ['phones', key] });
    const slots: Record<string, string | null> = {};
    const used = new Map<string, string>();
    for (const slot of slotsDef) {
        const raw = requested && slot.key in requested ? requested[slot.key] : defaults[slot.key];
        const value = phoneText(raw);
        if (!value) {
            slots[slot.key] = null;
            if (slot.required) issues.push({ message: `${slot.label} is required.`, path: ['phones', slot.key] });
            continue;
        }
        const option = options.find((o) => phoneKey(o.value) === phoneKey(value));
        if (!option) {
            issues.push({ message: `${slot.label} must be a number one of the two records holds.`, path: ['phones', slot.key] });
            continue;
        }
        const key = phoneKey(option.value);
        if (used.has(key)) issues.push({ message: `${option.display} is already in ${used.get(key)}.`, path: ['phones', slot.key] });
        used.set(key, slot.label);
        slots[slot.key] = option.value;
    }
    if (issues.length > 0) throw new HttpError(issues[0].message, 400, { code: 'VALIDATION_ERROR', errors: issues });
    const warnings: MergeIssue[] = options
        .filter((o) => o.from === 'loser' && !used.has(phoneKey(o.value)))
        .map((o) => ({ code: 'PHONE_DROPPED', message: `Will be dropped: ${o.display}. It stays readable in the merge record.`, field: 'phones' }));
    return { slots, warnings };
}

// ── The merged record ────────────────────────────────────────────────────────

export interface MergedInput {
    /** The survivor's DTO with the picked values (form shape, for the module's input schema). */
    merged: Dto;
    /** Which record each group's values came from (the service resolves Referred By and verification from it). */
    groupSides: Record<string, MergeSide>;
    warnings: MergeIssue[];
}

/**
 * The merged DTO: the survivor's values, with every key picked `loser` taken from the loser (a group whole), the phone
 * slots, and the rules that are not picks (copy flags, a contact's primary flag, a parent that was the loser). A missing
 * pick keeps the survivor's value. `picks` must have passed `assertPicks`.
 */
export function buildMergedInput(
    module: MergeModule,
    survivor: Dto,
    loser: Dto,
    picks: Record<string, MergeSide>,
    phones: Record<string, string | null> = {},
): MergedInput {
    const merged: Dto = { ...survivor, customFields: { ...((survivor.customFields ?? {}) as Record<string, unknown>) } };
    const custom = merged.customFields as Record<string, unknown>;
    const warnings: MergeIssue[] = [];
    const groupSides: Record<string, MergeSide> = {};
    for (const group of groupsOf(module)) {
        const side = picks[group.key] ?? 'survivor';
        groupSides[group.key] = side;
        if (side === 'loser') for (const key of group.keys) merged[key] = loser[key];
    }
    for (const [key, side] of Object.entries(picks)) {
        if (side !== 'loser' || groupSides[key] !== undefined) continue;
        if (key.startsWith(CUSTOM_PREFIX)) {
            const name = key.slice(CUSTOM_PREFIX.length);
            const value = customValue(loser, name);
            if (value === undefined) delete custom[name];
            else custom[name] = value;
        } else {
            merged[key] = loser[key];
        }
    }
    for (const [key, value] of Object.entries(phones)) merged[key] = value ?? '';

    // An "other" address copied from its record's primary, while the primary comes from the other record: the copy is
    // switched off, so the merged record keeps the address the user picked (the copying record's stored other values).
    const copy = COPY_FLAGS[module];
    if (copy && groupSides[copy.to] !== groupSides[copy.from]) {
        const source = groupSides[copy.to] === 'loser' ? loser : survivor;
        if (source[copy.flag] === true) merged[copy.flag] = false;
    }

    if (module === 'contacts') {
        // Primary contact: the loser's flag goes with its organization; otherwise the survivor stays primary, or becomes
        // primary when the loser was the primary contact of the same organization (the loser is hidden in the same
        // transaction, so there are never two live primaries).
        if (groupSides.organization === 'loser') merged.isPrimaryContact = loser.isPrimaryContact === true;
        else merged.isPrimaryContact = survivor.isPrimaryContact === true || (loser.isPrimaryContact === true && Boolean(loser.organizationId) && loser.organizationId === survivor.organizationId);
    }

    if (module === 'organizations') {
        const parent = typeof merged.memberOf === 'string' ? merged.memberOf.trim().toLowerCase() : '';
        const loserName = typeof loser.organizationName === 'string' ? loser.organizationName.trim().toLowerCase() : '';
        if (parent && parent === loserName) {
            merged.memberOf = '';
            merged.parentOrganizationId = '';
            warnings.push({ code: 'PARENT_WAS_LOSER', message: 'Parent was the merged record; cleared.', field: 'memberOf' });
        }
    }
    return { merged, groupSides, warnings };
}
