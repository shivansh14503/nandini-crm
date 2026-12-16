import {
    ALLOWED_TARGET_MODULES,
    allowedTargetFields,
    FIELD_CATALOG,
    METHOD_DESCRIPTIONS,
    MODULE_LABELS,
    targetFieldLabel,
    VALUE_TYPE_DESCRIPTIONS,
    type ModuleFieldCatalog,
    type RuleFieldCatalog,
    type ValueType,
} from './catalog.js';

/**
 * Duplicate rules (DAT-01, Jira CRM-258): the rule model, the built-in defaults and their validation. Stored as one
 * company setting, `data.duplicateRules` (modules/duplicates/duplicateRules.setting.ts). Matching runs only on the
 * server (modules/duplicates/duplicate.engine.ts); this folder is pure TypeScript and `npm run sync:duplicates` copies
 * it to frontend-crm/src/lib/duplicates for the admin page (Admin › Data › Duplicate Rules).
 */

export const DUP_MODULES = ['leads', 'contacts', 'organizations', 'referrals', 'products', 'opportunities', 'sub-opportunities'] as const;
/**
 * The same keys as the permission modules (roles/permissions.ts), except `sub-opportunities` (CRM-477), whose records
 * follow their parent opportunity's Opportunities access.
 */
export type DupModule = (typeof DUP_MODULES)[number];
/** `value` (CRM-462): any other form field, compared with the same field of the same module. */
export const MATCH_METHODS = ['exact', 'phone', 'email', 'gstNumber', 'pan', 'companyName', 'fuzzyName', 'value'] as const;
export type MatchMethod = (typeof MATCH_METHODS)[number];
/** `allow` = a hint while typing; never refuses a save. */
export const DUP_ACTIONS = ['block', 'warn', 'allow'] as const;
export type DupAction = (typeof DUP_ACTIONS)[number];
export const ON_UPDATE_OPTIONS = ['whenChanged', 'always', 'never'] as const;
export type OnUpdate = (typeof ON_UPDATE_OPTIONS)[number];
/** `open` = live and not Converted (lead targets only). */
export const TARGET_SCOPES = ['live', 'open'] as const;
export type TargetScope = (typeof TARGET_SCOPES)[number];

export interface DuplicateTarget {
    module: DupModule;
    fields: string[];
    scope: TargetScope;
}

export interface DuplicateRule {
    /** Built-in: `<module>.<key>` (e.g. `contacts.mobile`); admin-made: `r_` + 10 lower-case letters / digits. */
    id: string;
    /** 1–80 characters, e.g. "Same mobile number". */
    label: string;
    enabled: boolean;
    /** The saved record's field (a FIELD_CATALOG key); one field per rule. */
    field: string;
    method: MatchMethod;
    /** One or more; each target module at most once. */
    targets: DuplicateTarget[];
    action: DupAction;
    onUpdate: OnUpdate;
    /** Built-ins can't be deleted, only disabled (floors can't be disabled either). */
    builtIn: boolean;
    /** A floor: mirrors a database unique index, so it always blocks. */
    locked?: boolean;
    /**
     * Set when the rules are compiled, never stored: how a `value` rule's field holds its value and whether it is a
     * custom field (`withFieldSpecs`).
     */
    fieldSpec?: FieldSpec;
}

/** How a `value` rule's field is read and compared (from the rule field catalog). */
export interface FieldSpec {
    valueType: ValueType;
    custom: boolean;
    /** The field's form label (for messages). */
    label: string;
}

/**
 * The stored document's version. 2 (CRM-357): the built-in "Same GST Number" lead rule also compares with organizations.
 * 3 (CRM-453): the built-in "Same product name" rule also runs when an edit changes the name.
 * 4 (CRM-573): the GST Number rules and their match method are named after the GST Number field.
 * An older document is upgraded when read (`upgradeRulesDoc`); a save always writes the current version.
 */
export const RULES_DOC_VERSION = 4;

export interface DuplicateRulesDoc {
    version: 1 | 2 | 3 | 4;
    modules: Partial<Record<DupModule, DuplicateRule[]>>;
}

export interface RuleIssue {
    path: (string | number)[];
    message: string;
}

export const MAX_RULES_PER_MODULE = 20;
export const LABEL_MAX_LENGTH = 80;
export const ADMIN_RULE_ID = /^r_[a-z0-9]{10}$/;

const isDupModule = (value: unknown): value is DupModule => typeof value === 'string' && (DUP_MODULES as readonly string[]).includes(value);
const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === 'string' && (list as readonly string[]).includes(value);

// ── Defaults: today's checks, plus warn rules for mobiles and emails ───────────────────────────────────────────────

type RuleSeed = Omit<DuplicateRule, 'builtIn' | 'enabled' | 'onUpdate' | 'targets'> & {
    onUpdate?: OnUpdate;
    targets: [DupModule, string[], TargetScope?][];
};

const builtIn = (seed: RuleSeed): DuplicateRule => ({
    id: seed.id,
    label: seed.label,
    enabled: true,
    field: seed.field,
    method: seed.method,
    targets: seed.targets.map(([module, fields, scope]) => ({ module, fields, scope: scope ?? 'live' })),
    action: seed.action,
    onUpdate: seed.onUpdate ?? 'whenChanged',
    builtIn: true,
    ...(seed.locked ? { locked: true } : {}),
});

const DEFAULT_SEEDS: Record<DupModule, RuleSeed[]> = {
    leads: [
        { id: 'leads.mobile', label: 'Same mobile number', field: 'mobile', method: 'phone', action: 'warn', targets: [['leads', ['mobile', 'otherPhone'], 'open'], ['contacts', ['mobile', 'officePhone']]] },
        { id: 'leads.email', label: 'Same email address', field: 'emailAddress', method: 'email', action: 'warn', targets: [['leads', ['emailAddress'], 'open'], ['contacts', ['emailAddress']], ['organizations', ['corporateEmails']]] },
        // A lead's GST Number is compared with open leads and with organizations (customers), as its mobile and email are with
        // contacts (CRM-357: a lead for a business already in the CRM used to pass unnoticed).
        { id: 'leads.gstNumber', label: 'Same GST Number', field: 'gstNumber', method: 'gstNumber', action: 'warn', targets: [['leads', ['gstNumber'], 'open'], ['organizations', ['gstNumber']]] },
    ],
    contacts: [
        { id: 'contacts.mobile', label: 'Same mobile number', field: 'mobile', method: 'phone', action: 'warn', targets: [['contacts', ['mobile', 'officePhone']], ['leads', ['mobile', 'otherPhone'], 'open']] },
        { id: 'contacts.email', label: 'Same email address', field: 'emailAddress', method: 'email', action: 'warn', targets: [['contacts', ['emailAddress']], ['leads', ['emailAddress'], 'open'], ['organizations', ['corporateEmails']]] },
    ],
    organizations: [
        { id: 'organizations.legalName', label: 'Same legal name', field: 'organizationName', method: 'exact', action: 'block', locked: true, targets: [['organizations', ['organizationName']]] },
        { id: 'organizations.name', label: 'Same company name', field: 'organizationName', method: 'companyName', action: 'block', targets: [['organizations', ['organizationName', 'tradeName']]] },
        { id: 'organizations.gstNumber', label: 'Same GST Number', field: 'gstNumber', method: 'gstNumber', action: 'warn', targets: [['organizations', ['gstNumber']]] },
        { id: 'organizations.pan', label: 'Same PAN', field: 'panNumber', method: 'pan', action: 'warn', targets: [['organizations', ['panNumber']]] },
        { id: 'organizations.email', label: 'Same corporate email', field: 'corporateEmails', method: 'email', action: 'warn', targets: [['organizations', ['corporateEmails']]] },
    ],
    referrals: [
        { id: 'referrals.mobile', label: 'Same mobile number', field: 'mobile', method: 'phone', action: 'warn', targets: [['referrals', ['mobile']]] },
        { id: 'referrals.email', label: 'Same email address', field: 'emailAddress', method: 'email', action: 'warn', targets: [['referrals', ['emailAddress']]] },
    ],
    products: [
        // A product name is unique (CRM-453): a create, a restore and a rename are checked. An edit that keeps the name
        // isn't, so a product that already shares its name (from before) can still be edited.
        { id: 'products.name', label: 'Same product name', field: 'productName', method: 'exact', action: 'block', targets: [['products', ['productName']]] },
    ],
    // An Invoice No is used once (CRM-477): on an opportunity billed in full or on one sub-opportunity (a part bill),
    // never on both or on two of either. Locked: a reused invoice number would be a billing error, not a judgement call.
    opportunities: [
        {
            id: 'opportunities.invoiceNo',
            label: 'Same Invoice No',
            field: 'invoiceNo',
            method: 'exact',
            action: 'block',
            locked: true,
            targets: [['opportunities', ['invoiceNo']], ['sub-opportunities', ['invoiceNo']]],
        },
    ],
    'sub-opportunities': [
        {
            id: 'sub-opportunities.invoiceNo',
            label: 'Same Invoice No',
            field: 'invoiceNo',
            method: 'exact',
            action: 'block',
            locked: true,
            targets: [['sub-opportunities', ['invoiceNo']], ['opportunities', ['invoiceNo']]],
        },
    ],
};

/** A fresh copy of one module's built-in rules (or every module's). */
export function defaultRulesFor(module: DupModule): DuplicateRule[] {
    return DEFAULT_SEEDS[module].map(builtIn);
}

/** The built-in rules of every module. Treat as read-only; `defaultRulesFor` / `defaultRulesDoc` give copies. */
export const DEFAULT_RULES: Readonly<Record<DupModule, readonly DuplicateRule[]>> = Object.fromEntries(
    DUP_MODULES.map((module) => [module, defaultRulesFor(module)]),
) as Record<DupModule, DuplicateRule[]>;

/** The stored document's default: every module's built-in rules. */
export function defaultRulesDoc(): DuplicateRulesDoc {
    return { version: RULES_DOC_VERSION, modules: Object.fromEntries(DUP_MODULES.map((module) => [module, defaultRulesFor(module)])) };
}

const defaultRule = (module: DupModule, id: string): DuplicateRule | undefined => DEFAULT_RULES[module].find((rule) => rule.id === id);

const sameTargets = (a: readonly DuplicateTarget[], b: readonly DuplicateTarget[]): boolean =>
    a.length === b.length &&
    a.every((t, i) => t.module === b[i].module && t.scope === b[i].scope && t.fields.length === b[i].fields.length && t.fields.every((f, j) => f === b[i].fields[j]));

// ── Validation ───────────────────────────────────────────────────────────────

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
    value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;

/** Issues of one target; `path` is the target's own path. */
function targetIssues(module: DupModule, rule: Record<string, unknown>, raw: unknown, path: (string | number)[], seen: Set<string>, catalog: ModuleFieldCatalog): RuleIssue[] {
    const target = asRecord(raw);
    if (!target) return [{ path, message: 'Each target must say which module and fields to compare with.' }];
    const issues: RuleIssue[] = [];
    if (!isDupModule(target.module) || !ALLOWED_TARGET_MODULES[module].includes(target.module)) {
        return [{ path: [...path, 'module'], message: `${MODULE_LABELS[module]} can't be compared with that module.` }];
    }
    if (seen.has(target.module)) issues.push({ path: [...path, 'module'], message: `${MODULE_LABELS[target.module]} is listed twice.` });
    seen.add(target.module);
    const fieldDef = typeof rule.field === 'string' ? catalog[rule.field] : undefined;
    const allowedFields = fieldDef && isOneOf(MATCH_METHODS, rule.method) ? allowedTargetFields(module, rule.field as string, fieldDef, rule.method, target.module) : [];
    const fields = Array.isArray(target.fields) ? target.fields : [];
    if (fields.length === 0) {
        issues.push({ path: [...path, 'fields'], message: `Choose at least one field of ${MODULE_LABELS[target.module]} to compare with.` });
    } else if (fieldDef) {
        if (allowedFields.length === 0) issues.push({ path: [...path, 'module'], message: `${MODULE_LABELS[target.module]} has no field this rule can compare with.` });
        else if (fields.some((f) => typeof f !== 'string' || !allowedFields.includes(f))) {
            const labels = allowedFields.map((f) => (target.module === module ? catalog[f]?.label : undefined) ?? targetFieldLabel(target.module as DupModule, f));
            issues.push({ path: [...path, 'fields'], message: `${MODULE_LABELS[target.module]} can only be compared on ${labels.join(', ')}.` });
        } else if (new Set(fields).size !== fields.length) {
            issues.push({ path: [...path, 'fields'], message: 'A field is listed twice.' });
        }
    }
    if (!isOneOf(TARGET_SCOPES, target.scope)) {
        issues.push({ path: [...path, 'scope'], message: 'Choose which records to compare with.' });
    } else if (target.scope === 'open' && target.module !== 'leads') {
        issues.push({ path: [...path, 'scope'], message: 'Only leads can be limited to open records.' });
    }
    return issues;
}

/** Issues of one rule (shape, catalog, targets, action, floors). `path` is relative to the module's list. */
function ruleIssues(module: DupModule, raw: unknown, index: number, catalog: ModuleFieldCatalog): RuleIssue[] {
    const rule = asRecord(raw);
    if (!rule) return [{ path: [index], message: 'A rule must be an object.' }];
    const issues: RuleIssue[] = [];
    const at = (...rest: (string | number)[]) => [index, ...rest];
    const id = typeof rule.id === 'string' ? rule.id : '';
    const builtInDefault = defaultRule(module, id);

    if (builtInDefault) {
        if (rule.builtIn !== true) issues.push({ path: at('builtIn'), message: 'A built-in rule must stay marked as built-in.' });
    } else {
        if (!ADMIN_RULE_ID.test(id)) issues.push({ path: at('id'), message: 'A rule id must be r_ followed by 10 lower-case letters or digits.' });
        if (rule.builtIn !== false) issues.push({ path: at('builtIn'), message: 'Only the rules that come with the CRM are built-in.' });
        if (rule.locked !== undefined && rule.locked !== false) issues.push({ path: at('locked'), message: 'Only built-in rules can be locked.' });
    }

    const label = typeof rule.label === 'string' ? rule.label.trim() : '';
    if (!label) issues.push({ path: at('label'), message: 'Give the rule a name.' });
    else if (label.length > LABEL_MAX_LENGTH) issues.push({ path: at('label'), message: `The name can be at most ${LABEL_MAX_LENGTH} characters.` });
    if (typeof rule.enabled !== 'boolean') issues.push({ path: at('enabled'), message: 'Choose whether the rule is on.' });
    if (!isOneOf(DUP_ACTIONS, rule.action)) issues.push({ path: at('action'), message: 'Choose Block, Warn or Allow.' });
    if (!isOneOf(ON_UPDATE_OPTIONS, rule.onUpdate)) issues.push({ path: at('onUpdate'), message: 'Choose when the rule runs on an edit.' });

    const fieldDef = typeof rule.field === 'string' ? catalog[rule.field] : undefined;
    if (!fieldDef) issues.push({ path: at('field'), message: `This field can't be used in a ${MODULE_LABELS[module]} rule.` });
    if (!isOneOf(MATCH_METHODS, rule.method)) issues.push({ path: at('method'), message: 'Choose how values are compared.' });
    else if (fieldDef && !fieldDef.methods.includes(rule.method)) issues.push({ path: at('method'), message: `${fieldDef.label} can't be compared that way.` });
    if (rule.method === 'fuzzyName' && rule.action === 'block') {
        issues.push({ path: at('action'), message: 'A similar-name rule can only warn or allow: similar names may belong to different records.' });
    }

    if (!Array.isArray(rule.targets) || rule.targets.length === 0) {
        issues.push({ path: at('targets'), message: 'Choose at least one module to compare with.' });
    } else {
        const seen = new Set<string>();
        rule.targets.forEach((target, i) => issues.push(...targetIssues(module, rule, target, at('targets', i), seen, catalog)));
    }

    if (builtInDefault) {
        if (rule.field !== builtInDefault.field) issues.push({ path: at('field'), message: "A built-in rule's field can't change." });
        if (rule.method !== builtInDefault.method) issues.push({ path: at('method'), message: "A built-in rule's comparison can't change." });
        if (builtInDefault.locked) {
            const message = 'A database unique index enforces this rule, so only its name can change.';
            if (rule.locked !== true) issues.push({ path: at('locked'), message });
            if (rule.action !== 'block') issues.push({ path: at('action'), message });
            if (rule.enabled !== true) issues.push({ path: at('enabled'), message });
            if (rule.onUpdate !== builtInDefault.onUpdate) issues.push({ path: at('onUpdate'), message });
            if (!Array.isArray(rule.targets) || !sameTargets(rule.targets as DuplicateTarget[], builtInDefault.targets)) issues.push({ path: at('targets'), message });
        } else if (rule.locked !== undefined && rule.locked !== false) {
            issues.push({ path: at('locked'), message: 'Only the rules a database index enforces are locked.' });
        }
    }
    return issues;
}

/**
 * Rules that contradict each other: two enabled rules on the same field, compared the same way, that both look at one
 * column of one module. Which of them decides a match would depend on their actions alone, so the admin page and the
 * server refuse to save it (CRM-357): one rule per field, comparison and column.
 */
function overlapIssues(module: DupModule, rules: readonly unknown[], catalog: ModuleFieldCatalog): RuleIssue[] {
    const issues: RuleIssue[] = [];
    const seen = new Map<string, { index: number; label: string }>();
    rules.forEach((raw, index) => {
        const rule = asRecord(raw);
        if (!rule || rule.enabled !== true || typeof rule.field !== 'string' || typeof rule.method !== 'string' || !Array.isArray(rule.targets)) return;
        const fieldLabel = catalog[rule.field]?.label ?? rule.field;
        const reported = new Set<number>();
        rule.targets.forEach((rawTarget) => {
            const target = asRecord(rawTarget);
            if (!target || !isDupModule(target.module) || !Array.isArray(target.fields)) return;
            for (const column of target.fields) {
                if (typeof column !== 'string') continue;
                const key = `${rule.field}|${rule.method}|${target.module}|${column}`;
                const earlier = seen.get(key);
                if (!earlier) {
                    seen.set(key, { index, label: typeof rule.label === 'string' ? rule.label.trim() : '' });
                    continue;
                }
                if (earlier.index === index || reported.has(earlier.index)) continue;
                reported.add(earlier.index);
                const columnLabel = (target.module === module ? catalog[column]?.label : undefined) ?? targetFieldLabel(target.module, column);
                const what = `${fieldLabel} with ${MODULE_LABELS[target.module]} (${columnLabel})`;
                const label = typeof rule.label === 'string' ? rule.label.trim() : '';
                // On both rules, so whichever one the admin opens says why.
                issues.push(
                    { path: [index, 'targets'], message: `"${earlier.label || 'Another rule'}" already compares ${what} the same way. Change that rule instead, or turn one of them off.` },
                    { path: [earlier.index, 'targets'], message: `"${label || 'Another rule'}" also compares ${what} the same way. Keep one rule for it, or turn one of them off.` },
                );
            }
        });
    });
    return issues;
}

export interface ValidateOptions {
    /**
     * Also refuse rules that contradict each other (`overlapIssues`). On for a save and the admin page; off when the
     * stored rules are compiled, so a list saved before this check keeps working until an admin saves it again.
     */
    strict?: boolean;
    /**
     * The fields a rule of this module may be on (`buildRuleFieldCatalog`: the fixed catalog plus the form's other
     * fields). Default: the fixed catalog only.
     */
    fields?: ModuleFieldCatalog;
}

/** Issues of one module's rule list (paths relative to the list). Pure. */
export function validateModuleRules(module: DupModule, rules: unknown, { strict = true, fields = FIELD_CATALOG[module] }: ValidateOptions = {}): RuleIssue[] {
    if (!Array.isArray(rules)) return [{ path: [], message: 'The rules must be a list.' }];
    const issues: RuleIssue[] = [];
    if (rules.length > MAX_RULES_PER_MODULE) issues.push({ path: [], message: `A module can have at most ${MAX_RULES_PER_MODULE} rules.` });
    const ids = new Map<string, number>();
    rules.forEach((rule, index) => {
        issues.push(...ruleIssues(module, rule, index, fields));
        const id = asRecord(rule)?.id;
        if (typeof id === 'string') {
            if (ids.has(id)) issues.push({ path: [index, 'id'], message: 'Two rules have the same id.' });
            ids.set(id, index);
        }
    });
    for (const rule of DEFAULT_RULES[module]) {
        if (!ids.has(rule.id)) issues.push({ path: [], message: `The built-in rule "${rule.label}" can't be deleted; turn it off instead.` });
    }
    if (strict) issues.push(...overlapIssues(module, rules, fields));
    return issues;
}

/**
 * Issues of the whole document (paths start with the module key). Ids are unique across the document. `catalog`: the
 * fields rules may be on (default: the fixed catalog). Pure.
 */
export function validateRulesDoc(doc: unknown, catalog: Partial<RuleFieldCatalog> = FIELD_CATALOG): RuleIssue[] {
    const modules = asRecord(asRecord(doc)?.modules);
    if (!modules) return [{ path: [], message: 'The rules must list each module.' }];
    const issues: RuleIssue[] = [];
    const owner = new Map<string, string>();
    for (const [key, rules] of Object.entries(modules)) {
        if (!isDupModule(key)) {
            issues.push({ path: [key], message: `"${key}" is not a module duplicate rules apply to.` });
            continue;
        }
        issues.push(...validateModuleRules(key, rules, { fields: catalog[key] ?? FIELD_CATALOG[key] }).map((issue) => ({ ...issue, path: [key, ...issue.path] })));
        if (!Array.isArray(rules)) continue;
        rules.forEach((rule, index) => {
            const id = asRecord(rule)?.id;
            if (typeof id !== 'string') return;
            const other = owner.get(id);
            if (other !== undefined && other !== key) issues.push({ path: [key, index, 'id'], message: 'Two rules have the same id.' });
            owner.set(id, key);
        });
    }
    return issues;
}

// ── Upgrade ──────────────────────────────────────────────────────────────────

/** Version 1's built-in "Same GST Number" lead rule compared with open leads only. */
const V1_LEADS_GST_NUMBER_TARGETS: DuplicateTarget[] = [{ module: 'leads', fields: ['gstNumber'], scope: 'open' }];

/** Up to version 2 the built-in "Same product name" rule never ran on an edit (CRM-108). */
const V2_PRODUCTS_NAME_ON_UPDATE: OnUpdate = 'never';

/** Up to version 3 the GST Number rules, their match method and their label were named "GSTIN" (CRM-573). */
const V3_GST_RULE_IDS: Readonly<Record<string, string>> = { 'leads.gstin': 'leads.gstNumber', 'organizations.gstin': 'organizations.gstNumber' };
const V3_GST_METHOD = 'gstin';
const V3_GST_LABEL = 'Same GSTIN';

/** Every rule of a version 3 (or older) document with the GST Number names (admins' own rules on the method too). */
function renameGstRules(modules: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(
        Object.entries(modules).map(([module, rules]) => [
            module,
            Array.isArray(rules)
                ? rules.map((raw) => {
                      const rule = asRecord(raw);
                      if (!rule) return raw;
                      const id = typeof rule.id === 'string' ? (V3_GST_RULE_IDS[rule.id] ?? rule.id) : rule.id;
                      const method = rule.method === V3_GST_METHOD ? 'gstNumber' : rule.method;
                      const label = rule.label === V3_GST_LABEL ? 'Same GST Number' : rule.label;
                      return id === rule.id && method === rule.method && label === rule.label ? raw : { ...rule, id, method, label };
                  })
                : rules,
        ]),
    );
}

/**
 * A stored document as the current version reads it. Pure; returns the input when nothing changes.
 * - Version 1 → 2 (CRM-357): the built-in lead rule "Same GST Number" still on version 1's targets (an admin never changed
 *   them) also compares with organizations, as the default now does. Targets an admin changed are kept.
 * - Version 2 → 3 (CRM-453): product names are unique, so the built-in "Same product name" rule still set to never run
 *   on an edit (version 2's only choice for it) runs when the name changes, as the default now does.
 * - Version 3 → 4 (CRM-573): "GSTIN" became "GST Number": rule ids `<module>.gstin` → `<module>.gstNumber`, the match
 *   method `gstin` → `gstNumber` and the built-in label "Same GSTIN" → "Same GST Number" (a label an admin changed stays).
 *   Runs first, so the older steps see today's ids.
 */
export function upgradeRulesDoc<T extends Partial<DuplicateRulesDoc> | null | undefined>(doc: T): T {
    const stored = asRecord(doc?.modules);
    if (!doc || !stored || doc.version === RULES_DOC_VERSION) return doc;
    const modules = renameGstRules(stored);
    const next: Record<string, unknown> = { ...modules };
    if (doc.version === 1 && Array.isArray(modules.leads)) {
        const gstNumber = defaultRule('leads', 'leads.gstNumber');
        next.leads = modules.leads.map((raw) => {
            const rule = asRecord(raw);
            if (!gstNumber || rule?.id !== gstNumber.id || !Array.isArray(rule.targets) || !sameTargets(rule.targets as DuplicateTarget[], V1_LEADS_GST_NUMBER_TARGETS)) return raw;
            return { ...rule, targets: gstNumber.targets.map((t) => ({ ...t, fields: [...t.fields] })) };
        });
    }
    if (Array.isArray(modules.products)) {
        const name = defaultRule('products', 'products.name');
        next.products = modules.products.map((raw) => {
            const rule = asRecord(raw);
            if (!name || rule?.id !== name.id || rule.onUpdate !== V2_PRODUCTS_NAME_ON_UPDATE) return raw;
            return { ...rule, onUpdate: name.onUpdate };
        });
    }
    return { ...doc, version: RULES_DOC_VERSION, modules: next };
}

// ── Compile ──────────────────────────────────────────────────────────────────

const cloneRule = (rule: DuplicateRule): DuplicateRule => ({ ...rule, targets: rule.targets.map((t) => ({ ...t, fields: [...t.fields] })) });

/** Adds back any missing floor and resets any altered one (its label stays). Pure. */
export function ensureFloors(module: DupModule, rules: DuplicateRule[]): DuplicateRule[] {
    const out = rules.map(cloneRule);
    DEFAULT_RULES[module].forEach((floor, position) => {
        if (!floor.locked) return;
        const index = out.findIndex((rule) => rule.id === floor.id);
        if (index < 0) {
            out.splice(Math.min(position, out.length), 0, cloneRule(floor));
            return;
        }
        const label = out[index].label.trim() ? out[index].label : floor.label;
        out[index] = { ...cloneRule(floor), label };
    });
    return out;
}

export interface CompiledRules {
    modules: Record<DupModule, DuplicateRule[]>;
    /** Modules whose stored rules no longer validate: their defaults apply. */
    fallbacks: DupModule[];
    /** Admin rules left out because their field is no longer on the form (deleted or archived since). */
    dropped: { module: DupModule; ruleId: string; field: string }[];
}

/**
 * The rules with each `value` rule's `fieldSpec` set from the catalog (copies; other rules unchanged). Pure.
 */
export function withFieldSpecs(rules: readonly DuplicateRule[], fields: ModuleFieldCatalog): DuplicateRule[] {
    return rules.map((rule) => {
        const def = rule.method === 'value' ? fields[rule.field] : undefined;
        return def?.valueType ? { ...rule, fieldSpec: { valueType: def.valueType, custom: def.custom === true, label: def.label } } : rule;
    });
}

/**
 * The rules in force: per module, the stored list when it validates, else that module's defaults (listed in
 * `fallbacks`); a missing module uses its defaults. Floors are always present and unaltered. An admin rule on a field
 * the form no longer has (`catalog`; a custom field deleted or archived since) is left out (`dropped`) instead of
 * resetting the module. Pure.
 */
export function compileRulesDoc(doc: Partial<DuplicateRulesDoc> | null | undefined, catalog: Partial<RuleFieldCatalog> = FIELD_CATALOG): CompiledRules {
    const stored = asRecord(upgradeRulesDoc(doc)?.modules) ?? {};
    const fallbacks: DupModule[] = [];
    const dropped: CompiledRules['dropped'] = [];
    const modules = {} as Record<DupModule, DuplicateRule[]>;
    for (const key of DUP_MODULES) {
        const fields = catalog[key] ?? FIELD_CATALOG[key];
        const list = stored[key];
        if (list === undefined) {
            modules[key] = defaultRulesFor(key);
            continue;
        }
        const rules = Array.isArray(list)
            ? list.filter((raw) => {
                  const rule = asRecord(raw);
                  if (!rule || rule.builtIn === true || typeof rule.field !== 'string' || fields[rule.field]) return true;
                  dropped.push({ module: key, ruleId: String(rule.id), field: rule.field });
                  return false;
              })
            : list;
        if (validateModuleRules(key, rules, { strict: false, fields }).length > 0) {
            fallbacks.push(key);
            modules[key] = defaultRulesFor(key);
            continue;
        }
        modules[key] = withFieldSpecs(ensureFloors(key, rules as DuplicateRule[]), fields);
    }
    return { modules, fallbacks, dropped };
}

const behaviour = (rule: DuplicateRule) =>
    JSON.stringify([rule.id, rule.enabled, rule.field, rule.method, rule.targets.map((t) => [t.module, t.fields, t.scope]), rule.action, rule.onUpdate]);

/** Whether a module's rules behave exactly as the defaults (labels ignored); the import's bulk save needs it. Pure. */
export function rulesEqualDefaults(rules: readonly DuplicateRule[], module: DupModule): boolean {
    const defaults = DEFAULT_RULES[module];
    if (rules.length !== defaults.length) return false;
    const mine = rules.map(behaviour).sort();
    const theirs = defaults.map(behaviour).sort();
    return mine.every((value, i) => value === theirs[i]);
}

// ── Labels ───────────────────────────────────────────────────────────────────

/**
 * The plain-language sentence the admin card shows, e.g. "Compares Mobile with Leads (Mobile, Other phone, open
 * leads) and Contacts (Mobile, Office phone): same number in E.164 format". Pure.
 */
export function describeRule(rule: Pick<DuplicateRule, 'field' | 'method' | 'targets'>, module?: DupModule, catalog: Partial<RuleFieldCatalog> = FIELD_CATALOG): string {
    const fieldDef = module ? (catalog[module]?.[rule.field] ?? FIELD_CATALOG[module][rule.field]) : undefined;
    const fieldLabel = fieldDef?.label || findFieldLabel(rule.field);
    const targets = rule.targets.map((target) => {
        const parts = target.fields.map((f) => targetFieldLabel(target.module, f, catalog));
        if (target.scope === 'open') parts.push('open leads');
        return `${MODULE_LABELS[target.module]} (${parts.join(', ')})`;
    });
    const list = targets.length <= 1 ? targets.join('') : `${targets.slice(0, -1).join(', ')} and ${targets[targets.length - 1]}`;
    const how = rule.method === 'value' && fieldDef?.valueType ? VALUE_TYPE_DESCRIPTIONS[fieldDef.valueType] : METHOD_DESCRIPTIONS[rule.method];
    return `Compares ${fieldLabel} with ${list}: ${how}`;
}

function findFieldLabel(field: string): string {
    for (const key of DUP_MODULES) {
        const label = FIELD_CATALOG[key][field]?.label;
        if (label) return label;
    }
    return field;
}
