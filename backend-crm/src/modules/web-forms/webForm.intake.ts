import { StatusCodes } from 'http-status-codes';
import { ENV } from '../../config/env.js';
import { HttpError, type ApiFieldError } from '../../utils/httpError.js';
import { instantToZonedWallClock } from '../../utils/zonedTime.js';
import { normalizePhone } from '../../validators/common.js';
import { checkModulePayload, type ModuleFieldConfig } from '../form-configs/customFieldValidator.js';
import { leadInputSchema, NEW_STATUS, type LeadInput } from '../leads/lead.validator.js';
import { CUSTOM_PREFIX, isBuiltInKey, MESSAGE_KEY, NAME_KEY, type WebFormFieldDef } from './webForm.fields.js';

/**
 * A web form submission's answers (SAL-05): checked against the form's fields, then turned into the new lead.
 *
 * - Required fields, option lists (only active options) and value shapes are checked here; custom fields also get
 *   their Form Builder format and rule checks (`checkModulePayload`), built-in fields the lead's own rules
 *   (`leadInputSchema`). Every refusal is a 400 VALIDATION_ERROR on `['values', <field key>]`, so the page marks the field.
 * - The lead: the form's Lead Source, Status New, a Call follow-up 30 business minutes on, remarks naming the form, and
 *   a Description with the form, the page, the referrer, the UTM tags, the consent and every answer.
 */

export type FormField = WebFormFieldDef & { required: boolean };

export interface SubmissionContext {
    formName: string;
    formTitle: string;
    submittedAt: Date;
    pageUrl: string | null;
    referrer: string | null;
    utm: { source?: string | null; medium?: string | null; campaign?: string | null; term?: string | null; content?: string | null };
    /** The consent text the visitor ticked (null: none asked). */
    consentText: string | null;
}

export interface CheckedAnswers {
    name: string;
    email: string | null;
    phone: string | null;
    /** Built-in lead fields, as the lead create input takes them. */
    lead: Record<string, unknown>;
    customFields: Record<string, unknown>;
    message: string | null;
    /** "Label: value" of every answer (the Description and the log). */
    lines: { key: string; label: string; value: string }[];
}

const valuePath = (key: string) => ['values', key];
const fieldIssue = (key: string, message: string): ApiFieldError => ({ path: valuePath(key), message });

export function throwAnswerIssues(issues: ApiFieldError[]): void {
    if (issues.length) throw new HttpError(issues[0].message, StatusCodes.BAD_REQUEST, { code: 'VALIDATION_ERROR', errors: issues });
}

const INVALID = Symbol('invalid');

/** A value in the shape its input produces, or INVALID. Blank text is null. */
function normalize(field: FormField, raw: unknown): unknown {
    if (raw === undefined || raw === null) return null;
    if (field.type === 'checkbox') return typeof raw === 'boolean' ? raw : INVALID;
    if (field.type === 'multiselect') {
        const list = Array.isArray(raw) ? raw : [raw];
        if (!list.every((v) => typeof v === 'string')) return INVALID;
        const values = [...new Set((list as string[]).map((v) => v.trim()).filter(Boolean))];
        return values.length ? values : null;
    }
    if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
    if (typeof raw !== 'string') return INVALID;
    const text = raw.trim();
    if (!text) return null;
    return field.type === 'phone' ? normalizePhone(text) : text;
}

/** Checks the answers against the form's fields; throws 400 VALIDATION_ERROR listing every problem. */
export function checkAnswers(fields: readonly FormField[], values: Readonly<Record<string, unknown>>): CheckedAnswers {
    const issues: ApiFieldError[] = [];
    const answers = new Map<string, unknown>();
    for (const field of fields) {
        const value = normalize(field, values[field.key]);
        if (value === INVALID) {
            issues.push(fieldIssue(field.key, `${field.label} has an invalid value.`));
            continue;
        }
        if (field.required && (value === null || value === false)) {
            issues.push(fieldIssue(field.key, field.type === 'checkbox' ? `${field.label} must be ticked.` : `${field.label} is required.`));
            continue;
        }
        if (value === null) continue;
        if (field.options) {
            const allowed = new Set(field.options.map((o) => o.value));
            const picked = Array.isArray(value) ? (value as string[]) : [value as string];
            const unknown = picked.find((v) => !allowed.has(v));
            if (unknown !== undefined) {
                issues.push(fieldIssue(field.key, `${field.label}: "${unknown}" is not an available option.`));
                continue;
            }
        }
        answers.set(field.key, value);
    }

    // Custom fields: their Form Builder format and rule checks (required and options were checked above).
    const customDefs = fields.filter((f) => f.custom && f.definition && answers.has(f.key));
    const customFields: Record<string, unknown> = {};
    for (const f of customDefs) customFields[f.definition!.fieldKey] = answers.get(f.key);
    let sanitized: Record<string, unknown> = {};
    if (customDefs.length) {
        const config: ModuleFieldConfig = {
            module: 'leads',
            fields: customDefs.map((f) => ({ ...f.definition!, isRequired: false, isActive: true, isVisibleInForm: true })),
            activeOptions: new Map(),
        };
        try {
            sanitized = checkModulePayload(config, {}, customFields);
        } catch (err) {
            if (!(err instanceof HttpError) || !err.errors) throw err;
            for (const e of err.errors) issues.push(fieldIssue(`${CUSTOM_PREFIX}${String(e.path?.[1] ?? '')}`, e.message));
        }
    }
    throwAnswerIssues(issues);

    const lead: Record<string, unknown> = {};
    for (const [key, value] of answers) {
        if (!isBuiltInKey(key)) continue;
        lead[key] = key === 'emailAddress' ? [{ email: value, isPrimary: true }] : value;
    }
    const lines = fields.flatMap((f) => (answers.has(f.key) && f.key !== MESSAGE_KEY ? [{ key: f.key, label: f.label, value: displayValue(answers.get(f.key)) }] : []));
    const message = (answers.get(MESSAGE_KEY) as string | undefined) ?? null;
    return {
        name: String(answers.get(NAME_KEY) ?? ''),
        email: (answers.get('emailAddress') as string | undefined)?.toLowerCase() ?? null,
        phone: ((answers.get('mobile') ?? answers.get('otherPhone')) as string | undefined) ?? null,
        lead,
        customFields: sanitized,
        message,
        lines,
    };
}

const displayValue = (value: unknown): string => (Array.isArray(value) ? value.join(', ') : typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value));

/** The lead's Description: where the submission came from, then every answer, then the message. */
export function submissionDescription(answers: CheckedAnswers, ctx: SubmissionContext): string {
    const sent = instantToZonedWallClock(ctx.submittedAt, ENV.BUSINESS_TIMEZONE).replace('T', ' ').slice(0, 16);
    const utm = Object.entries(ctx.utm)
        .filter(([, v]) => v)
        .map(([k, v]) => `${k} ${v}`)
        .join(', ');
    const head = [
        `Web form "${ctx.formName}" (${ctx.formTitle}), sent ${sent}.`,
        ctx.pageUrl ? `Page: ${ctx.pageUrl}` : null,
        ctx.referrer ? `Came from: ${ctx.referrer}` : null,
        utm ? `UTM: ${utm}` : null,
        ctx.consentText ? `Consent ticked: "${ctx.consentText}"` : null,
    ].filter(Boolean);
    const body = answers.lines.map((l) => `${l.label}: ${l.value}`);
    return [head.join('\n'), body.join('\n'), answers.message ? `Message:\n${answers.message}` : null].filter(Boolean).join('\n\n');
}

export interface LeadExtras {
    leadSource: string;
    assignedTo: string;
    slot: { date: string; time: string };
    description: string;
    formName: string;
}

/**
 * The lead create input. A built-in answer the lead rules refuse is a 400 on that field; anything else refused is a
 * server-side problem (thrown as an Error: the submission is kept as failed).
 */
export function leadInputFor(answers: CheckedAnswers, extras: LeadExtras): LeadInput {
    const parsed = leadInputSchema.safeParse({
        ...answers.lead,
        description: extras.description,
        leadSource: extras.leadSource,
        status: NEW_STATUS,
        followupType: 'Call',
        nextFollowupDate: extras.slot.date,
        nextFollowupTime: extras.slot.time,
        remarks: `Enquiry from web form "${extras.formName}"`,
        assignedTo: extras.assignedTo,
        customFields: answers.customFields,
    });
    if (parsed.success) return parsed.data;
    const visitorIssues = parsed.error.issues.filter((i) => typeof i.path[0] === 'string' && Object.hasOwn(answers.lead, i.path[0]));
    throwAnswerIssues(visitorIssues.map((i) => fieldIssue(String(i.path[0]), i.message)));
    throw new Error(`invalid_lead: ${parsed.error.issues[0]?.message ?? 'the lead values were refused'}`);
}
