/**
 * Stage settings (CUS-01, Jira CRM-296): what each option of a stage dropdown (lead Status, opportunity Sales Stage,
 * Quote Stage) means. Each option can have a win probability, a forecast category, the fields a record must fill to
 * enter the stage and the stages it may move to next. They are stored in the option's meta under `stage`. Whether a
 * stage closes the record (won, lost) comes from the CRM's own rules and is not set here.
 *
 * Pure: no imports from outside `core/`, because `npm run sync:stage-settings` copies this folder to
 * frontend-crm/src/lib/stage-settings. The Form Builder, the record forms and the API all read the same rules.
 */

/** Option meta key the settings are stored under. */
export const STAGE_META_KEY = 'stage';

export const STAGE_MODULES = ['leads', 'opportunities', 'quotations'] as const;
export type StageModule = (typeof STAGE_MODULES)[number];

/** The stage field of each module. Its dropdown is the one the field is linked to in the Form Builder. */
export const STAGE_FIELDS: Readonly<Record<StageModule, { fieldKey: string; label: string }>> = {
    leads: { fieldKey: 'status', label: 'Status' },
    opportunities: { fieldKey: 'salesStage', label: 'Sales Stage' },
    quotations: { fieldKey: 'quoteStage', label: 'Quote Stage' },
};

export const isStageModule = (value: unknown): value is StageModule => typeof value === 'string' && (STAGE_MODULES as readonly string[]).includes(value);

/**
 * Users pick the stage on leads and opportunities, so entry fields and next stages apply there. Quote Stage is set
 * only by the quotation stage rules (CRM-246), so it has a probability and a forecast category only.
 */
export const stageHasTransitions = (module: StageModule): boolean => module !== 'quotations';

export const FORECAST_CATEGORIES = ['pipeline', 'best_case', 'commit', 'omitted', 'won', 'lost'] as const;
export type ForecastCategory = (typeof FORECAST_CATEGORIES)[number];
/** The categories an admin picks from for an open stage. Won and Lost follow the stage's outcome. */
export const OPEN_FORECAST_CATEGORIES = ['pipeline', 'best_case', 'commit', 'omitted'] as const;
export type OpenForecastCategory = (typeof OPEN_FORECAST_CATEGORIES)[number];

export const FORECAST_LABELS: Readonly<Record<ForecastCategory, string>> = {
    pipeline: 'Pipeline',
    best_case: 'Best case',
    commit: 'Commit',
    omitted: 'Omitted',
    won: 'Won',
    lost: 'Lost',
};

/** open: the record is still being worked; won / lost: it is closed; closed: it ended without a result (a revised quotation). */
export type StageOutcome = 'open' | 'won' | 'lost' | 'closed';

export const OUTCOME_LABELS: Readonly<Record<StageOutcome, string>> = {
    open: 'Open',
    won: 'Closed won',
    lost: 'Closed lost',
    closed: 'Closed',
};

/**
 * The CRM's closing rules, restated here because the core imports nothing (stageSettings.contract.test.ts checks
 * them against the modules): a lead is won once Converted and lost at a Status with "Closes the lead" on; an
 * opportunity is won at Closed Won and lost at Closed Lost; a quotation follows its Quote Stage's automatic rule.
 */
export const CONVERTED_LEAD_STATUS = 'Converted';
export const CLOSES_LEAD_META_KEY = 'closesLead';
export const CLOSED_WON_SALES_STAGE = 'Closed Won';
export const CLOSED_LOST_SALES_STAGE = 'Closed Lost';
export const QUOTE_STAGE_RULE_META_KEY = 'quoteStageRule';
const QUOTE_RULE_OUTCOMES: Readonly<Record<string, StageOutcome>> = { confirmed: 'won', closed_lost: 'lost', revised: 'closed' };

export const MAX_REQUIRED_FIELDS = 50;
export const MAX_NEXT_STAGES = 200;
const FIELD_KEY = /^[A-Za-z][A-Za-z0-9_]{0,79}$/;
const OPTION_ID = /^[A-Za-z0-9_-]{1,50}$/;

/** What an admin set on one stage option. */
export interface StageSettings {
    /** Win probability, 0-100; null = not set. */
    probability: number | null;
    /** null = Pipeline. */
    forecast: OpenForecastCategory | null;
    /** Field keys (built-in or custom) a record must fill to move into the stage. */
    requiredFields: string[];
    /** Option ids of the stages a record may move to from this one; empty = any stage. */
    nextStages: string[];
}

export const EMPTY_STAGE_SETTINGS: StageSettings = { probability: null, forecast: null, requiredFields: [], nextStages: [] };

/** The option fields the rules read (the Form Builder's option DTO has them all). */
export interface StageOptionInput {
    id: string;
    value: string;
    label?: string;
    isActive?: boolean;
    sortOrder?: number;
    meta?: Record<string, unknown> | null;
}

export interface ResolvedStage {
    id: string;
    value: string;
    label: string;
    outcome: StageOutcome;
    /** Won 100, lost / closed 0, open stages as set (null = not set). */
    probability: number | null;
    forecast: ForecastCategory;
    /** Empty on quotations and on a stage only the CRM sets (a Converted lead). */
    requiredFields: string[];
    nextStages: string[];
    /** Set only by the CRM (a Converted lead, any Quote Stage): no entry fields or next stages. */
    systemSet: boolean;
}

export interface StageIssue {
    /** The field the message shows on: the stage field, or a field the stage needs. */
    field: string;
    message: string;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isOpenForecast = (value: unknown): value is OpenForecastCategory =>
    typeof value === 'string' && (OPEN_FORECAST_CATEGORIES as readonly string[]).includes(value);
const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The stage's outcome, from the CRM's own closing rules. */
export function stageOutcome(module: StageModule, option: Pick<StageOptionInput, 'value' | 'meta'>): StageOutcome {
    const value = option.value.trim();
    if (module === 'leads') {
        if (value === CONVERTED_LEAD_STATUS) return 'won';
        return option.meta?.[CLOSES_LEAD_META_KEY] === true ? 'lost' : 'open';
    }
    if (module === 'opportunities') {
        if (value === CLOSED_WON_SALES_STAGE) return 'won';
        return value === CLOSED_LOST_SALES_STAGE ? 'lost' : 'open';
    }
    const rule = option.meta?.[QUOTE_STAGE_RULE_META_KEY];
    return (typeof rule === 'string' && QUOTE_RULE_OUTCOMES[rule]) || 'open';
}

/** The stored settings of an option, tolerating anything malformed (it reads as not set). */
export function readStageSettings(meta: Record<string, unknown> | null | undefined): StageSettings {
    const raw = meta?.[STAGE_META_KEY];
    if (!isPlainObject(raw)) return EMPTY_STAGE_SETTINGS;
    const probability = typeof raw.probability === 'number' && Number.isInteger(raw.probability) && raw.probability >= 0 && raw.probability <= 100 ? raw.probability : null;
    const strings = (value: unknown, pattern: RegExp) =>
        Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === 'string' && pattern.test(v)))] : [];
    return {
        probability,
        forecast: isOpenForecast(raw.forecast) ? raw.forecast : null,
        requiredFields: strings(raw.requiredFields, FIELD_KEY),
        nextStages: strings(raw.nextStages, OPTION_ID),
    };
}

/** Problems with a `stage` meta value an admin saves (paths are inside the `stage` object). Empty = valid. */
export function stageSettingsIssues(raw: unknown): { path: (string | number)[]; message: string }[] {
    if (raw === null || raw === undefined) return [];
    if (!isPlainObject(raw)) return [{ path: [], message: 'Stage settings must be an object.' }];
    const issues: { path: (string | number)[]; message: string }[] = [];
    for (const key of Object.keys(raw)) {
        if (!['probability', 'forecast', 'requiredFields', 'nextStages'].includes(key)) issues.push({ path: [key], message: `Unknown stage setting '${key}'.` });
    }
    const { probability, forecast, requiredFields, nextStages } = raw;
    if (probability !== undefined && probability !== null && !(typeof probability === 'number' && Number.isInteger(probability) && probability >= 0 && probability <= 100)) {
        issues.push({ path: ['probability'], message: 'Probability must be a whole number from 0 to 100.' });
    }
    if (forecast !== undefined && forecast !== null && !isOpenForecast(forecast)) {
        issues.push({ path: ['forecast'], message: `Forecast category must be one of ${OPEN_FORECAST_CATEGORIES.map((c) => FORECAST_LABELS[c]).join(', ')}.` });
    }
    const list = (value: unknown, key: string, pattern: RegExp, max: number, what: string) => {
        if (value === undefined || value === null) return;
        if (!Array.isArray(value)) return void issues.push({ path: [key], message: `${what} must be a list.` });
        if (value.length > max) issues.push({ path: [key], message: `At most ${max} ${what.toLowerCase()}.` });
        const seen = new Set<string>();
        value.forEach((entry, i) => {
            if (typeof entry !== 'string' || !pattern.test(entry)) issues.push({ path: [key, i], message: `${what} has an invalid entry.` });
            else if (seen.has(entry)) issues.push({ path: [key, i], message: `${what} lists '${entry}' twice.` });
            else seen.add(entry);
        });
    };
    list(requiredFields, 'requiredFields', FIELD_KEY, MAX_REQUIRED_FIELDS, 'Required fields');
    list(nextStages, 'nextStages', OPTION_ID, MAX_NEXT_STAGES, 'Next stages');
    return issues;
}

/**
 * The settings to store for an edit: values equal to "not set" are left out, and `undefined` comes back when
 * nothing is set, so the option's meta loses the `stage` key.
 */
export function compactStageSettings(settings: StageSettings): Partial<StageSettings> | undefined {
    const out: Partial<StageSettings> = {};
    if (settings.probability !== null) out.probability = settings.probability;
    if (settings.forecast !== null && settings.forecast !== 'pipeline') out.forecast = settings.forecast;
    if (settings.requiredFields.length) out.requiredFields = settings.requiredFields;
    if (settings.nextStages.length) out.nextStages = settings.nextStages;
    return Object.keys(out).length ? out : undefined;
}

/** One stage as the rules apply it: closed stages take their fixed probability and forecast. */
export function resolveStage(module: StageModule, option: StageOptionInput): ResolvedStage {
    const outcome = stageOutcome(module, option);
    const settings = readStageSettings(option.meta);
    const systemSet = !stageHasTransitions(module) || (module === 'leads' && option.value.trim() === CONVERTED_LEAD_STATUS);
    const fixed: Partial<Record<StageOutcome, { probability: number; forecast: ForecastCategory }>> = {
        won: { probability: 100, forecast: 'won' },
        lost: { probability: 0, forecast: 'lost' },
        closed: { probability: 0, forecast: 'omitted' },
    };
    return {
        id: option.id,
        value: option.value,
        label: option.label ?? option.value,
        outcome,
        probability: fixed[outcome]?.probability ?? settings.probability,
        forecast: fixed[outcome]?.forecast ?? settings.forecast ?? 'pipeline',
        requiredFields: systemSet ? [] : settings.requiredFields,
        nextStages: systemSet ? [] : settings.nextStages,
        systemSet,
    };
}

/** The dropdown's active stages, in the admin's order. */
export function resolveStages(module: StageModule, options: readonly StageOptionInput[]): ResolvedStage[] {
    return options
        .filter((o) => o.isActive !== false)
        .slice()
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
        .map((o) => resolveStage(module, o));
}

/** The stage stored as `value` (case and spaces ignored), if it is still an active option. */
export const findStage = (stages: readonly ResolvedStage[], value: string | null | undefined): ResolvedStage | undefined =>
    value ? stages.find((s) => sameText(s.value, value)) : undefined;

/**
 * The stages a record at `from` may move to (itself included), or null when any stage may follow. A list naming
 * only removed options counts as no list.
 */
export function allowedNextStages(stages: readonly ResolvedStage[], from: string | null | undefined): ResolvedStage[] | null {
    const source = findStage(stages, from);
    if (!source || source.nextStages.length === 0) return null;
    const ids = new Set(source.nextStages);
    const allowed = stages.filter((s) => ids.has(s.id));
    return allowed.length ? [source, ...allowed.filter((s) => s.id !== source.id)] : null;
}

/** Empty as a required field reads it: blank text, an unticked checkbox, a list of blank entries (email rows too). */
const isBlank = (value: unknown): boolean => {
    if (value === undefined || value === null || value === false) return true;
    if (typeof value === 'string') return value.trim() === '';
    if (Array.isArray(value)) return value.every((v) => isBlank(v));
    if (isPlainObject(value)) return Object.values(value).every((v) => isBlank(v));
    return false;
};

export interface StageChangeInput {
    module: StageModule;
    stages: readonly ResolvedStage[];
    /** The stored stage; null for a new record. */
    from: string | null;
    to: string;
    /** The record as it will be saved: built-in fields and custom field values by key. */
    values: Readonly<Record<string, unknown>>;
    /** Keys of the module's active form fields: a required field no longer on the form is ignored. */
    formFields: ReadonlySet<string>;
}

/**
 * Why a record can't move from `from` to `to`: the stage isn't one `from` allows next, or a field the stage needs is
 * empty. Nothing when the stage doesn't change, or when it is set only by the CRM.
 */
export function stageChangeIssues({ module, stages, from, to, values, formFields }: StageChangeInput): StageIssue[] {
    if (!stageHasTransitions(module)) return [];
    const target = findStage(stages, to);
    if (!target || target.systemSet || (from !== null && sameText(from, to))) return [];
    const stageField = STAGE_FIELDS[module];
    const issues: StageIssue[] = [];
    const allowed = from === null ? null : allowedNextStages(stages, from);
    if (allowed && !allowed.some((s) => s.id === target.id)) {
        const source = findStage(stages, from)!;
        const names = allowed.filter((s) => s.id !== source.id).map((s) => s.label);
        issues.push({ field: stageField.fieldKey, message: `${target.label} can't follow ${source.label}. Pick ${names.join(', ')}.` });
    }
    for (const key of target.requiredFields) {
        if (key === stageField.fieldKey || !formFields.has(key)) continue;
        if (isBlank(values[key])) issues.push({ field: key, message: `Required to move to ${target.label}.` });
    }
    return issues;
}

/** The form fields that can be required to enter a stage: active fields on the form, the stage field excepted. */
export function stageEntryFields<F extends { fieldKey: string; label: string; isActive: boolean; isVisibleInForm: boolean; isDeleted?: boolean }>(
    module: StageModule,
    fields: readonly F[],
): F[] {
    return fields.filter((f) => f.isActive && f.isVisibleInForm && !f.isDeleted && f.fieldKey !== STAGE_FIELDS[module].fieldKey);
}
