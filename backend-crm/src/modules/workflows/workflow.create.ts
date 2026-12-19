import { WORKFLOW_MODULE_INFO } from './workflow.modules.js';
import type { AuthUser } from '../../types/user.types.js';
import type { ApiFieldError } from '../../utils/httpError.js';
import { addDays } from '../../utils/zonedTime.js';
import { buildModuleFieldConfig, type ModuleFieldConfig } from '../form-configs/customFieldValidator.js';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { buildImportPayload, CUSTOM_FIELD_PREFIX, importableFields, splitDateTime } from '../imports/importValues.js';
import { CONTRACT_CREATE_YES, isActiveProductStatus } from '../products/product.validator.js';
import { normalizeTaxRate } from '../shared/lineItemMath.js';
import { splitSerials } from '../opportunities/opportunity.tallySerials.js';
import { CREATE_COPY_SOURCES, CREATE_RECORD_MODULES, CREATE_WITH_PRODUCTS, type CreateRecordModule, type WorkflowModule } from './workflow.constants.js';
import type { CreateRecordField, CreateRecordProduct } from './workflow.core.js';

/**
 * "Create a record" (CRM-635): a new lead, contact, organization, opportunity, contract (CRM-645), ticket or referral
 * made from field values the way an import row is (`buildImportPayload`: a dropdown takes an option's value or label,
 * dates are read day first, Yes / No for checkboxes), then saved through the module's service, which applies the form's
 * required fields and rules. "Copy from this record" (CRM-645) fills the new record from the one the rule runs on first
 * (workflow.copy.ts reads it; the pure parts are here). Pure but for the `fill` passed in.
 */

/** The services a new record is saved through (the module's own create, with its rules and record event). */
export type CreateService = { create(body: unknown, user: AuthUser): Promise<object> };

/** Owner field of the modules a workflow creates in; filled from the record's owner when the rule leaves it out. */
const OWNER_FIELD = 'assignedTo';
const DATE_TYPES: ReadonlySet<string> = new Set(['date', 'datetime']);

export interface CreatableField {
    key: string;
    label: string;
    fieldType: string;
    isRequired: boolean;
    /** A dropdown's active option values (empty: free text). */
    options: string[];
}

/** "Copy from this record" of one record module into another (CRM-645). */
export interface CreateCopy {
    /** "Copy from this opportunity". */
    label: string;
    /** What it copies, in a sentence or two (the editor's hint). */
    description: string;
    /** Fields of the new record it fills (the editor doesn't ask for them). */
    covers: string[];
}

export interface CreateTarget {
    module: CreateRecordModule;
    /** "Ticket", "Lead"… */
    label: string;
    fields: CreatableField[];
    /** What "Copy from this record" brings from the rule's module (null: nothing to copy from it). */
    copy: CreateCopy | null;
    /** Whether the action names products (the new record's line items). */
    products: boolean;
}

const COPIES: Readonly<Partial<Record<CreateRecordModule, Partial<Record<WorkflowModule, CreateCopy>>>>> = {
    contracts: {
        opportunities: {
            label: 'Copy from this opportunity',
            description:
                "Its organization, contact, Invoice No and Invoice Date, and a link to it. One contract is made for each Contract Title of its products (Contract Create = Yes), with that product's Tally Serial No, unless a Contract Title is set below. A title the opportunity already has a contract for is skipped, and only a Closed Won opportunity gets contracts (as on the contract form).",
            covers: ['contractTitle', 'organizationName', 'contact', 'opportunity', 'tallySerialNo', 'invoiceNo', 'invoiceDate'],
        },
    },
    opportunities: {
        opportunities: {
            label: 'Copy from this opportunity',
            description:
                "Its organization, contact, contact number and email, Product Category and line items (products, quantities, discounts, descriptions and Tally serials), priced at the Product Catalog's MRP of today.",
            covers: ['organizationName', 'contact', 'contactNumber', 'contactEmail', 'productCategory'],
        },
        contracts: {
            label: 'Copy from this contract',
            description:
                "Its organization and contact, and its product (the product of its Contract Title, as sold on the contract's opportunity) with the contract's Tally Serial No, priced at the Product Catalog's MRP of today: a renewal deal.",
            covers: ['organizationName', 'contact', 'productCategory'],
        },
    },
};

/** "Copy from this record" of `source` records into a new `target` record, or null when it can't be copied. */
export function createCopyOf(target: CreateRecordModule, source: WorkflowModule): CreateCopy | null {
    return CREATE_COPY_SOURCES[target]?.includes(source) ? (COPIES[target]?.[source] ?? null) : null;
}

const takesProducts = (module: CreateRecordModule) => (CREATE_WITH_PRODUCTS as readonly string[]).includes(module);

const singular = (module: CreateRecordModule) => {
    const name = WORKFLOW_MODULE_INFO[module].singular;
    return `${name[0].toUpperCase()}${name.slice(1)}`;
};

/** The key a value is stored under in an import-style row (custom fields under `customFields.`). */
const cellKey = (field: { fieldKey: string; isSystem: boolean }) => (field.isSystem ? field.fieldKey : `${CUSTOM_FIELD_PREFIX}${field.fieldKey}`);

function creatableOf(config: ModuleFieldConfig): CreatableField[] {
    return importableFields(config).map((f) => ({
        key: f.fieldKey,
        label: f.label,
        fieldType: f.fieldType,
        isRequired: f.isRequired,
        options: f.dropdownCategoryId ? [...new Set(config.optionLookup?.get(f.dropdownCategoryId)?.values() ?? [])] : [],
    }));
}

/** What "Create a record" can make from `source` records, with the fields of each module's creation form. */
export function createTargets(configs: FormConfigsPayload, source: WorkflowModule): CreateTarget[] {
    return CREATE_RECORD_MODULES.map((module) => ({
        module,
        label: singular(module),
        fields: creatableOf(buildModuleFieldConfig(configs, module)),
        copy: createCopyOf(module, source),
        products: takesProducts(module),
    }));
}

/** The parts of a "Create a record" action the checks and the payload read. */
export interface CreateRecordSpec {
    targetModule: CreateRecordModule;
    fields: readonly CreateRecordField[];
    copy: boolean;
    products: readonly CreateRecordProduct[];
}

/**
 * Problems of a "Create a record" action against the target's form; `at` builds an error path under the action.
 * `source`: the rule's module (what "Copy from this record" copies from).
 */
export function createRecordProblems(
    action: CreateRecordSpec,
    configs: FormConfigsPayload,
    source: WorkflowModule,
    sourceHasOwner: boolean,
    at: (...path: string[]) => string[],
): ApiFieldError[] {
    const fields = new Map(creatableOf(buildModuleFieldConfig(configs, action.targetModule)).map((f) => [f.key, f]));
    const errors: ApiFieldError[] = [];
    const noun = singular(action.targetModule).toLowerCase();
    const copy = action.copy ? createCopyOf(action.targetModule, source) : null;
    if (action.copy && !copy) errors.push({ path: at('copy'), message: `A new ${noun} can't be copied from this record.` });
    if (takesProducts(action.targetModule)) {
        if (action.products.length === 0 && !copy) errors.push({ path: at('products'), message: `Add a product: an ${noun} needs at least one line item.` });
        const ids = action.products.map((p) => p.productId);
        const twice = ids.findIndex((id, i) => ids.indexOf(id) !== i);
        if (twice !== -1) errors.push({ path: at('products', String(twice), 'productId'), message: 'This product is added twice: set its quantity instead.' });
    } else if (action.products.length > 0) {
        errors.push({ path: at('products'), message: `A ${noun} has no line items.` });
    }
    // What the copy fills counts as set.
    const seen = new Set<string>(copy?.covers ?? []);
    const set = new Set<string>();
    action.fields.forEach((entry, i) => {
        const field = fields.get(entry.fieldKey);
        if (!field) errors.push({ path: at('fields', String(i), 'fieldKey'), message: `"${entry.fieldKey}" is not a field of the ${noun} form.` });
        else if (set.has(entry.fieldKey)) errors.push({ path: at('fields', String(i), 'fieldKey'), message: `${field.label} is set twice.` });
        else if (entry.days !== null && !DATE_TYPES.has(field.fieldType)) errors.push({ path: at('fields', String(i), 'days'), message: `${field.label} is not a date field.` });
        else if (entry.days === null && !entry.value.trim()) errors.push({ path: at('fields', String(i), 'value'), message: `Enter the ${field.label}.` });
        seen.add(entry.fieldKey);
        set.add(entry.fieldKey);
    });
    const missing = [...fields.values()].filter((f) => f.isRequired && !seen.has(f.key) && !(f.key === OWNER_FIELD && sourceHasOwner));
    if (missing.length) {
        errors.push({ path: at('fields'), message: `The ${noun} form needs: ${missing.map((f) => f.label).join(', ')}.` });
    }
    return errors;
}

/** `HH:mm` of the next full hour (a date-time "today plus N days" is due then; 23:59 late in the evening). */
function nextHour(now: string): string {
    const hour = Number(now.slice(11, 13)) + 1;
    return hour > 23 ? '23:59' : `${String(hour).padStart(2, '0')}:00`;
}

/**
 * The new record's payload: each value filled (`fill`: merge fields), read like an import cell, plus the record's owner
 * as the new record's when the rule sets none. Throws 400 naming a value the field can't take. Pure but for `fill`.
 */
export function createRecordPayload(
    action: Pick<CreateRecordSpec, 'targetModule' | 'fields'>,
    configs: FormConfigsPayload,
    fill: (text: string) => string,
    clock: { today: string; now: string },
    owner: string | null,
): Record<string, unknown> {
    const config = buildModuleFieldConfig(configs, action.targetModule);
    const byKey = new Map(importableFields(config).map((f) => [f.fieldKey, f]));
    const cells: Record<string, string> = {};
    for (const entry of action.fields) {
        const field = byKey.get(entry.fieldKey);
        if (!field) continue;
        const value =
            entry.days !== null ? `${addDays(clock.today, entry.days)}${field.fieldType === 'datetime' ? ` ${nextHour(clock.now)}` : ''}` : fill(entry.value).trim();
        cells[cellKey(field)] = value;
    }
    if (owner && byKey.has(OWNER_FIELD) && !cells[OWNER_FIELD]) cells[OWNER_FIELD] = owner;
    const { payload, customFields } = buildImportPayload(config, cells);
    // The lead and opportunity forms keep the follow-up's date and time apart (as their imports do).
    if (FOLLOW_UP_SPLIT.has(action.targetModule) && typeof payload.nextFollowupDate === 'string') {
        const next = splitDateTime(payload.nextFollowupDate);
        payload.nextFollowupDate = next.date;
        if (next.time) payload.nextFollowupTime = next.time;
    }
    return { ...payload, customFields };
}

const FOLLOW_UP_SPLIT: ReadonlySet<CreateRecordModule> = new Set(['leads', 'opportunities']);

// ── Copy from this record (CRM-645) ──────────────────────────────────────────

/** A linked record's name and the key of its id: an action that sets the name links by that name, not the copied id. */
const LINK_IDS: Readonly<Record<string, string>> = { organizationName: 'organizationId', contact: 'contactId', opportunity: 'opportunityId' };

const isBlank = (value: unknown) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);

/**
 * The new record's payload: the copied values under the ones the action sets (a value the action sets wins, and a
 * linked record's name it sets drops the copied id of that link). Custom fields merge the same way.
 */
export function withCopiedValues(payload: Record<string, unknown>, copied: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = { ...payload };
    for (const [key, value] of Object.entries(copied)) {
        if (key === 'customFields' || isBlank(value) || !isBlank(out[key])) continue;
        const linkName = Object.keys(LINK_IDS).find((name) => LINK_IDS[name] === key);
        if (linkName && !isBlank(payload[linkName])) continue;
        out[key] = value;
    }
    return out;
}

/** A line of the opportunity a contract is copied from, with its product's contract settings. */
export interface ContractSourceLine {
    tallySerialNo: string | null;
    product: { contractCreate: string; contractTitle: string | null } | null;
}

export interface ContractPlan {
    /** The contracts to make: a Contract Title each, with the Tally Serial No it takes. */
    create: { contractTitle: string; tallySerialNo: string }[];
    /** Titles the opportunity already has a contract for (skipped). */
    existing: string[];
}

const titleKey = (title: string | null | undefined) => (title ?? '').trim().toLowerCase();
const firstSerial = (line: ContractSourceLine | undefined) => (line ? (splitSerials(line.tallySerialNo)[0] ?? '') : '');

/**
 * The contracts "Copy from this opportunity" makes (CRM-645): one per Contract Title of the lines' products (Contract
 * Create = Yes; several products may share a title), in line order, each with the first Tally Serial No of a line
 * whose product carries it. `title`: the Contract Title the action sets, which makes one contract with that title,
 * its serial picked as the contract form picks it (that title's line, else the first line with a serial). Titles in
 * `existingTitles` (the opportunity's live contracts) are skipped, so a rule that runs again makes no second contract.
 */
export function contractPlan(lines: readonly ContractSourceLine[], title: string | null, existingTitles: readonly string[]): ContractPlan {
    const carries = (line: ContractSourceLine, key: string) =>
        line.product?.contractCreate === CONTRACT_CREATE_YES && titleKey(line.product.contractTitle) === key && key !== '';
    const withSerial = lines.filter((line) => firstSerial(line) !== '');
    const wanted: { contractTitle: string; tallySerialNo: string }[] = [];
    if (title?.trim()) {
        const key = titleKey(title);
        wanted.push({ contractTitle: title.trim(), tallySerialNo: firstSerial(withSerial.find((line) => carries(line, key)) ?? withSerial[0]) });
    } else {
        for (const line of lines) {
            const key = titleKey(line.product?.contractTitle);
            if (!carries(line, key) || wanted.some((w) => titleKey(w.contractTitle) === key)) continue;
            wanted.push({ contractTitle: (line.product?.contractTitle ?? '').trim(), tallySerialNo: firstSerial(withSerial.find((l) => carries(l, key))) });
        }
    }
    const taken = new Set(existingTitles.map(titleKey));
    return {
        create: wanted.filter((w) => !taken.has(titleKey(w.contractTitle))),
        existing: wanted.filter((w) => taken.has(titleKey(w.contractTitle))).map((w) => w.contractTitle),
    };
}

/** A Product Catalog row a named product becomes a line from. */
export interface CatalogProduct {
    id: string;
    productName: string;
    mrp: number | null;
    taxRate: string | null;
    description: string | null;
    status: string;
    isDeleted: boolean;
}

/** Why a product can't become a workflow's line item (null: it can). */
export function catalogProductProblem(product: CatalogProduct | undefined): string | null {
    if (!product || product.isDeleted) return 'A product of this action is no longer in the Product Catalog. Pick it again.';
    if (!isActiveProductStatus(product.status)) return `${product.productName} is Inactive in the Product Catalog.`;
    if (!product.mrp || product.mrp <= 0) return `${product.productName} has no MRP in the Product Catalog, so a workflow can't price it.`;
    if (!normalizeTaxRate(product.taxRate)) return `${product.productName} has no Tax Rate in the Product Catalog.`;
    return null;
}

/** A line item of a catalog product: its MRP, Tax Rate and Description, no discount (as picked on the form). */
export function catalogLine(product: CatalogProduct, quantity: number, tallySerialNo: string | null = null): Record<string, unknown> {
    return {
        productId: product.id,
        productName: product.productName,
        quantity,
        rate: product.mrp ?? 0,
        taxRate: normalizeTaxRate(product.taxRate),
        discount: 0,
        discountType: 'percentage',
        description: product.description ?? '',
        ...(tallySerialNo ? { tallySerialNo } : {}),
    };
}
