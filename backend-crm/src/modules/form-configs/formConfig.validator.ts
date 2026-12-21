import { z } from 'zod';
import { booleanQuery } from '../../validators/common.js';
import type { AdminAreaKey } from '../roles/adminAreas.js';
import { CATEGORY_MODULES, CRM_MODULES, CUSTOM_FIELD_TYPES, FIELD_SIZES } from './formConfig.defaults.js';
import { CLOSES_LEAD_META_KEY, RATING_RULE_META_KEY, ratingLimitsSchema, ratingRuleSchema } from '../leads/lead.rating.js';
import { NO_FOLLOW_UP_META_KEY, OPPORTUNITY_STAGES_META_KEY, opportunityStagesSchema } from '../opportunities/opportunity.followUp.js';
import { CALENDAR_SYNC_META_KEY, CALENDAR_SYNC_SETTING_KEY, calendarSyncSettingsSchema } from '../integrations/calendarSyncSettings.js';
import { VIDEO_MEETING_META_KEY } from '../calendar-sync/conference.rules.js';
import { QUOTE_STAGE_RULE_META_KEY, QUOTE_STAGE_RULES, isQuoteStageRule } from '../quotations/quotation.stageOptions.js';
import { BOOKING_SETTING_KEY, bookingSettingsSchema } from '../booking-links/bookingLink.settings.js';
import { EMAIL_LOGGING_SETTING_KEY, emailLoggingSettingsSchema } from '../email-log/emailLog.settings.js';
import { SUB_OPPORTUNITY_SUBMODULES_SETTING_KEY, SUBMODULE_FORMS, SUBMODULES_SETTING_KEY, submodulesSchemaFor, subOpportunitySubmodulesSchema } from './submodules.setting.js';
import { BULK_ACTION_FORMS, BULK_ACTIONS_SETTING_KEY, bulkActionsSchemaFor } from './bulkActions.setting.js';
import { isRecordLinkTarget } from './recordLinkFields.js';
import { FIELD_RULE_FORMS, FIELD_RULES_SETTING_KEY, fieldRulesSchema } from './fieldRules.setting.js';
import { CONTRACT_RENEWAL_SETTING_KEY, renewalReminderSettingSchema } from '../contracts/contract.renewal.js';
import { normalizeFormattedText } from '../pdf/document/formattedText.js';

/**
 * Request schemas for /api/form-configs. Rules that depend on the stored row (system options can't be renamed or
 * deleted, core-locked fields can't be hidden, made optional or deleted)
 * are enforced in formConfig.service.ts, where the row is known.
 */

const KEY_MESSAGE = 'Use lowercase letters, digits and underscores, starting with a letter.';

/** Blank / null → undefined, otherwise trimmed and bounded. */
const optionalTrimmed = (max: number) =>
    z.preprocess(
        (value) => (value === null || (typeof value === 'string' && value.trim() === '') ? undefined : value),
        z.string().trim().max(max).optional(),
    );

/** Like `optionalTrimmed`, but an explicit '' / null clears the stored value (→ null) instead of meaning "unchanged". */
const clearableText = (max: number) =>
    z.preprocess(
        (value) => (value === '' || value === null ? null : value),
        z.string().trim().max(max).nullable().optional(),
    );

/**
 * A field's placeholder / hint: null resets it to the form's own (coded) text, while '' is kept and blanks it
 * (the admin cleared the text, so the form shows none).
 */
const blankableText = (max: number) => z.string().trim().max(max).nullable().optional();

const label = (field: string, max: number) =>
    z.string({ error: `${field} is required.` }).trim().min(1, { message: `${field} is required.` }).max(max, { message: `${field} cannot exceed ${max} characters.` });

/**
 * Free-form option meta, except the keys the app reads: a Customer Response option's Rating rule (`ratingRule`),
 * Sales Stages (`opportunityStages`) and "No follow-up" switch (`noFollowUp`), a Status option's "Closes the
 * lead" switch (`closesLead`), and a Followup Type option's "Send to calendars" switch (`calendarSync`, Admin › API
 * Integrations) and "Video meeting" switch (`videoMeeting`, Calendar Phase 3), and a quotation Terms / Payment Terms
 * template's description (`description`, Jira CRM-99), and the automatic rule a Quote Stage option stands for
 * (`quoteStageRule`, CRM-239). docs/lead-rating-rules.md, docs/api-plan.md (Opportunities, Integrations).
 */
const OPTION_DESCRIPTION_META_KEY = 'description';

const metaSchema = z
    .record(z.string(), z.unknown())
    .nullable()
    .optional()
    .superRefine((meta, ctx) => {
        if (!meta) return;
        if (RATING_RULE_META_KEY in meta) {
            const rule = ratingRuleSchema.safeParse(meta[RATING_RULE_META_KEY]);
            if (!rule.success) ctx.addIssue({ code: 'custom', path: [RATING_RULE_META_KEY], message: rule.error.issues[0]?.message ?? 'Invalid Rating rule.' });
        }
        if (CLOSES_LEAD_META_KEY in meta && typeof meta[CLOSES_LEAD_META_KEY] !== 'boolean') {
            ctx.addIssue({ code: 'custom', path: [CLOSES_LEAD_META_KEY], message: '"Closes the lead" must be on or off.' });
        }
        if (OPPORTUNITY_STAGES_META_KEY in meta && !opportunityStagesSchema.safeParse(meta[OPPORTUNITY_STAGES_META_KEY]).success) {
            ctx.addIssue({ code: 'custom', path: [OPPORTUNITY_STAGES_META_KEY], message: 'Sales Stages must be a list of stage names.' });
        }
        if (NO_FOLLOW_UP_META_KEY in meta && typeof meta[NO_FOLLOW_UP_META_KEY] !== 'boolean') {
            ctx.addIssue({ code: 'custom', path: [NO_FOLLOW_UP_META_KEY], message: '"No follow-up" must be on or off.' });
        }
        if (CALENDAR_SYNC_META_KEY in meta && typeof meta[CALENDAR_SYNC_META_KEY] !== 'boolean') {
            ctx.addIssue({ code: 'custom', path: [CALENDAR_SYNC_META_KEY], message: '"Send to calendars" must be on or off.' });
        }
        if (VIDEO_MEETING_META_KEY in meta && typeof meta[VIDEO_MEETING_META_KEY] !== 'boolean') {
            ctx.addIssue({ code: 'custom', path: [VIDEO_MEETING_META_KEY], message: '"Video meeting" must be on or off.' });
        }
        if (QUOTE_STAGE_RULE_META_KEY in meta && !isQuoteStageRule(meta[QUOTE_STAGE_RULE_META_KEY])) {
            ctx.addIssue({ code: 'custom', path: [QUOTE_STAGE_RULE_META_KEY], message: `The Quote Stage rule must be one of ${QUOTE_STAGE_RULES.join(', ')}.` });
        }
        // Long text: no length limit (.claude/rules/long-text-fields.md).
        if (OPTION_DESCRIPTION_META_KEY in meta && typeof meta[OPTION_DESCRIPTION_META_KEY] !== 'string') {
            ctx.addIssue({ code: 'custom', path: [OPTION_DESCRIPTION_META_KEY], message: 'The option description must be text.' });
        }
    })
    // A template's description keeps its formatting (CRM-383): the editor's HTML subset, sanitized.
    .transform((meta) =>
        meta && typeof meta[OPTION_DESCRIPTION_META_KEY] === 'string'
            ? { ...meta, [OPTION_DESCRIPTION_META_KEY]: normalizeFormattedText(meta[OPTION_DESCRIPTION_META_KEY] as string) }
            : meta,
    );

/** Key of a Convert Lead section: a record's form section key, or `convert_…` for one made on Convert Lead. */
const CONVERT_SECTION_KEY = /^[a-z][a-z0-9_]{0,79}$/;

/**
 * Convert Lead's own sections of a contact / organization / opportunity (setting `convertSections`): renamed and
 * deleted sections of the record's form (by its section key) and sections made on Convert Lead (`custom`). Sections
 * not listed show as on the record's form. Deleting a section never deletes its fields.
 */
export const convertSectionsSchema = z
    .array(
        z.object({
            key: z.string().trim().regex(CONVERT_SECTION_KEY, { message: KEY_MESSAGE }),
            label: label('Section', 120),
            /** Made on Convert Lead (not a section of the record's form). */
            custom: z.boolean().optional(),
            /** A section of the record's form that Convert Lead doesn't show (its fields were moved to another one). */
            deleted: z.boolean().optional(),
        }),
    )
    .max(200)
    .superRefine((sections, ctx) => {
        const seen = new Set<string>();
        sections.forEach((s, i) => {
            if (seen.has(s.key)) ctx.addIssue({ code: 'custom', path: [i, 'key'], message: `Section key '${s.key}' is listed twice.` });
            seen.add(s.key);
        });
    });

/** Module settings an admin can change (`PUT /modules/:module/settings/:settingKey`), by `module:settingKey`. */
export const MODULE_SETTING_SCHEMAS: Readonly<Record<string, z.ZodType>> = {
    'leads:ratingNewLead': ratingLimitsSchema,
    'contacts:convertSections': convertSectionsSchema,
    'organizations:convertSections': convertSectionsSchema,
    'opportunities:convertSections': convertSectionsSchema,
    /** Form Builder › Contracts › Renewal Rules: days before the End Date the Renewal Reminder falls (CRM-463). */
    [`contracts:${CONTRACT_RENEWAL_SETTING_KEY}`]: renewalReminderSettingSchema,
    /** Admin › Integrations company calendar-sync settings (integrations/calendarSyncSettings.ts). */
    [`activities:${CALENDAR_SYNC_SETTING_KEY}`]: calendarSyncSettingsSchema,
    /** Company booking-link settings: switch and who may create links (booking-links/bookingLink.settings.ts). */
    [`activities:${BOOKING_SETTING_KEY}`]: bookingSettingsSchema,
    /** Company email-logging settings: switch, default for people, visibility, retention (email-log/emailLog.settings.ts). */
    [`activities:${EMAIL_LOGGING_SETTING_KEY}`]: emailLoggingSettingsSchema,
    /** Form Builder › Submodules: which submodules each form's detail view sidebar lists (submodules.setting.ts). */
    ...Object.fromEntries(SUBMODULE_FORMS.map((m) => [`${m}:${SUBMODULES_SETTING_KEY}`, submodulesSchemaFor(m)])),
    /** Form Builder › Opportunities › Submodules of Sub-opportunities: the sub-opportunity record page's sidebar (CRM-660). */
    [`opportunities:${SUB_OPPORTUNITY_SUBMODULES_SETTING_KEY}`]: subOpportunitySubmodulesSchema,
    /** Form Builder › Bulk Actions: which bulk actions each list offers, their order, the Bulk update fields (bulkActions.setting.ts). */
    ...Object.fromEntries(BULK_ACTION_FORMS.map((m) => [`${m}:${BULK_ACTIONS_SETTING_KEY}`, bulkActionsSchemaFor(m)])),
    /** Form Builder › Field Rules: show / hide / require / fill in / limit / check fields by value (fieldRules.setting.ts). */
    ...Object.fromEntries(FIELD_RULE_FORMS.map((m) => [`${m}:${FIELD_RULES_SETTING_KEY}`, fieldRulesSchema])),
};

/**
 * The admin area that may change each module setting (SEC-10), by the same `module:settingKey` keys as
 * MODULE_SETTING_SCHEMAS (formConfig.validator.test.ts checks): the new-lead Rating limits (the Rating Rules page) and
 * the contract Renewal Rules belong to Automation, Convert Lead sections to Customization, the company calendar /
 * booking / email-logging switches to Channels and integrations (Admin › Integrations), each form's Submodules,
 * Bulk Actions and Field Rules to Customization.
 */
export const MODULE_SETTING_AREAS: Readonly<Record<string, AdminAreaKey>> = {
    'leads:ratingNewLead': 'automation',
    'contacts:convertSections': 'customization',
    'organizations:convertSections': 'customization',
    'opportunities:convertSections': 'customization',
    [`contracts:${CONTRACT_RENEWAL_SETTING_KEY}`]: 'automation',
    [`activities:${CALENDAR_SYNC_SETTING_KEY}`]: 'channels',
    [`activities:${BOOKING_SETTING_KEY}`]: 'channels',
    [`activities:${EMAIL_LOGGING_SETTING_KEY}`]: 'channels',
    ...Object.fromEntries(SUBMODULE_FORMS.map((m) => [`${m}:${SUBMODULES_SETTING_KEY}`, 'customization' as const])),
    [`opportunities:${SUB_OPPORTUNITY_SUBMODULES_SETTING_KEY}`]: 'customization',
    ...Object.fromEntries(BULK_ACTION_FORMS.map((m) => [`${m}:${BULK_ACTIONS_SETTING_KEY}`, 'customization' as const])),
    ...Object.fromEntries(FIELD_RULE_FORMS.map((m) => [`${m}:${FIELD_RULES_SETTING_KEY}`, 'customization' as const])),
};

/** The admin area a module setting needs; Customization for a key the table doesn't name (the save answers 404 then). */
export const moduleSettingArea = (module: string, settingKey: string): AdminAreaKey => MODULE_SETTING_AREAS[`${module}:${settingKey}`] ?? 'customization';

export const moduleSchema = z.enum(CRM_MODULES, { error: `module must be one of: ${CRM_MODULES.join(', ')}.` });

// ── Params & query ───────────────────────────────────────────────────────────

export const categoryKeyParamSchema = z.object({ categoryKey: z.string().trim().min(1).max(80) });
export const optionIdParamSchema = z.object({ optionId: z.string().trim().min(1).max(50) });
export const fieldIdParamSchema = z.object({ fieldId: z.string().trim().min(1).max(50) });
export const sharedFieldIdParamSchema = z.object({ sharedFieldId: z.string().trim().min(1).max(50) });
export const moduleParamSchema = z.object({ module: moduleSchema });
export const sectionParamSchema = z.object({ module: moduleSchema, sectionKey: z.string().trim().min(1).max(80) });
export const moduleSettingParamSchema = z.object({ module: moduleSchema, settingKey: z.string().trim().min(1).max(80) });

export const formConfigQuerySchema = z.object({ includeInactive: booleanQuery });

// ── Dropdown categories ──────────────────────────────────────────────────────

export const createCategorySchema = z.object({
    /** The dropdown's key is derived from it (snake_case) and follows renames. */
    label: label('Label', 120),
    module: z.enum(CATEGORY_MODULES).default('shared'),
    description: optionalTrimmed(300),
    /** Initial option values (labels default to the values). */
    options: z.array(label('Option', 200)).max(200).default([]),
});

export const updateCategorySchema = z
    .object({
        /** An admin-created dropdown's key follows it; a built-in dropdown keeps its key. */
        label: label('Label', 120).optional(),
        description: clearableText(300),
        /** Owning module, or 'shared' (lists it under every module's Dropdowns). */
        module: z.enum(CATEGORY_MODULES).optional(),
    })
    .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to update.' });

// ── Dropdown options ─────────────────────────────────────────────────────────

export const createOptionSchema = z.object({
    /** The option's name: shown in forms and stored on records (an option's value is its label). */
    value: label('Option', 200),
    meta: metaSchema,
});

export const updateOptionSchema = z
    .object({
        /** Renames the option; its stored value follows (records too). Blocked for system options. */
        label: label('Option', 200).optional(),
        meta: metaSchema,
        /** Pre-selected on new records; false leaves the field empty (its placeholder shows). */
        isDefault: z.boolean().optional(),
    })
    .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to update.' });

export const reorderOptionsSchema = z.object({
    optionIds: z.array(z.string().trim().min(1).max(50)).min(1).max(500),
});

// ── Form fields ──────────────────────────────────────────────────────────────

const fieldSize = z.enum(FIELD_SIZES).nullable().optional();
/** Built-in tab keys and admin-created tab slugs (e.g. `compliance_legal`). */
export const TAB_KEY_PATTERN = /^[a-z][a-z0-9_]{1,39}$/;
const tabKey = z.string().trim().max(40).regex(TAB_KEY_PATTERN, { message: KEY_MESSAGE });
/** Display name of a custom tab (ignored on built-in tabs, whose names are fixed). */
const tabLabel = optionalTrimmed(120);

export const createFieldSchema = z
    .object({
        module: moduleSchema,
        /** The field's key is derived from it (derivedKeys.ts). */
        label: label('Label', 120),
        fieldType: z.enum(CUSTOM_FIELD_TYPES, { error: `fieldType must be one of: ${CUSTOM_FIELD_TYPES.join(', ')}.` }),
        tabKey,
        tabLabel,
        /** Existing section to join; omitted → derived from `sectionLabel` (a new section). */
        sectionKey: z.string().trim().max(80).optional(),
        sectionLabel: label('Section', 120),
        fieldSize,
        placeholder: optionalTrimmed(200),
        hint: optionalTrimmed(200),
        defaultValue: optionalTrimmed(500),
        isRequired: z.boolean().default(false),
        isVisibleInForm: z.boolean().default(true),
        isVisibleInDrawer: z.boolean().default(true),
        /** select / multiselect: an existing category … */
        dropdownCategoryKey: optionalTrimmed(80),
        /** … or options for a new category created with the field. */
        newOptions: z.array(label('Option', 200)).max(200).optional(),
        validationRules: z.record(z.string(), z.unknown()).optional(),
        /**
         * Places this shared field on the form (CRM-471): its label, type, dropdown, texts, default and checks come from
         * the shared field (those sent are ignored); placement, width, Required and visibility from this body.
         */
        sharedFieldId: z.string().trim().min(1).max(50).optional(),
    })
    .superRefine((field, ctx) => {
        if (field.sharedFieldId) return;
        const isChoice = field.fieldType === 'select' || field.fieldType === 'multiselect';
        if (isChoice && !field.dropdownCategoryKey && !(field.newOptions && field.newOptions.length > 0)) {
            ctx.addIssue({
                code: 'custom',
                path: ['dropdownCategoryKey'],
                message: 'Choose a dropdown category or add at least one option.',
            });
        }
        if (!isChoice && (field.dropdownCategoryKey || field.newOptions?.length)) {
            ctx.addIssue({ code: 'custom', path: ['fieldType'], message: 'Only select / multi-select fields have dropdown options.' });
        }
        // A "Record link" field says which module's records it holds (CRM-395).
        if (field.fieldType === 'recordlink' && !isRecordLinkTarget(field.validationRules?.linkModule)) {
            ctx.addIssue({ code: 'custom', path: ['validationRules', 'linkModule'], message: 'Choose which module this field links to.' });
        }
    });

/** A shared field (CRM-471): what every form it is placed on shows. Placed on forms with POST /fields { sharedFieldId }. */
export const createSharedFieldSchema = z
    .object({
        /** Its key is derived from it (derivedKeys.ts), the same on every form. */
        label: label('Label', 120),
        fieldType: z.enum(CUSTOM_FIELD_TYPES, { error: `fieldType must be one of: ${CUSTOM_FIELD_TYPES.join(', ')}.` }),
        placeholder: optionalTrimmed(200),
        hint: optionalTrimmed(200),
        defaultValue: optionalTrimmed(500),
        dropdownCategoryKey: optionalTrimmed(80),
        newOptions: z.array(label('Option', 200)).max(200).optional(),
        validationRules: z.record(z.string(), z.unknown()).optional(),
    })
    .superRefine((field, ctx) => {
        const isChoice = field.fieldType === 'select' || field.fieldType === 'multiselect';
        if (isChoice && !field.dropdownCategoryKey && !(field.newOptions && field.newOptions.length > 0)) {
            ctx.addIssue({
                code: 'custom',
                path: ['dropdownCategoryKey'],
                message: 'Choose a dropdown category or add at least one option.',
            });
        }
        if (!isChoice && (field.dropdownCategoryKey || field.newOptions?.length)) {
            ctx.addIssue({
                code: 'custom',
                path: ['fieldType'],
                message: 'Only select / multi-select fields have dropdown options.',
            });
        }
        if (field.fieldType === 'recordlink' && !isRecordLinkTarget(field.validationRules?.linkModule)) {
            ctx.addIssue({
                code: 'custom',
                path: ['validationRules', 'linkModule'],
                message: 'Choose which module this field links to.',
            });
        }
    });

export const updateFieldSchema = z
    .object({
        /** A custom field's key follows it, moving stored values, filters and PDF paths with it. */
        label: label('Label', 120).optional(),
        /** Select / multi-select fields only: switches between the two. */
        fieldType: z.enum(['select', 'multiselect']).optional(),
        /** Any field may move to another tab. */
        tabKey: tabKey.optional(),
        tabLabel,
        /** Any field may move to another section. */
        sectionKey: z.string().trim().min(1).max(80).optional(),
        sectionLabel: label('Section', 120).optional(),
        fieldSize,
        placeholder: blankableText(200),
        hint: blankableText(200),
        defaultValue: clearableText(500),
        /** Blocked (false) for core-locked fields. */
        isRequired: z.boolean().optional(),
        /** Blocked (false) for core-locked fields. */
        isVisibleInForm: z.boolean().optional(),
        isVisibleInDrawer: z.boolean().optional(),
        /** Fields that link to a record (RECORD_LINK_FIELDS) only: a click opens that record in a new tab (CRM-380). */
        opensRecordInNewTab: z.boolean().optional(),
        /** Contacts / organizations / opportunities: shown on Convert Lead. Core Convert Lead fields can't be hidden. */
        isVisibleInConvert: z.boolean().optional(),
        /** Convert Lead's own "required"; null → the record's form setting. Blocked (false) for core-locked fields. */
        convertIsRequired: z.boolean().nullable().optional(),
        /** Convert Lead's own width ('auto' = no width); null → the record's form setting. */
        convertFieldSize: z.enum([...FIELD_SIZES, 'auto']).nullable().optional(),
        /** The field's section on Convert Lead (see convertSectionsSchema); null → its section on the record's form. */
        convertSectionKey: z.string().trim().regex(CONVERT_SECTION_KEY, { message: KEY_MESSAGE }).nullable().optional(),
        /** null unlinks; select / multiselect fields only. */
        dropdownCategoryKey: z.string().trim().min(1).max(80).nullable().optional(),
        validationRules: z.record(z.string(), z.unknown()).nullable().optional(),
    })
    .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to update.' });

export const reorderFieldsSchema = z.object({
    fieldIds: z.array(z.string().trim().min(1).max(50)).min(1).max(1000),
});

/** Convert Lead's own field order (contacts / organizations / opportunities); an empty list clears it. */
export const reorderConvertFieldsSchema = z.object({
    fieldIds: z.array(z.string().trim().min(1).max(50)).max(1000),
});

export const renameSectionSchema = z.object({ sectionLabel: label('Section', 120) });

/** POST /fields/:fieldId/make-shared: which other forms' copies join (all fitting ones when left out). */
export const makeSharedSchema = z.object({ fieldIds: z.array(z.string().trim().min(1).max(50)).max(50).optional() });

/** POST /shared-fields/:sharedFieldId/unshare (CRM-536): the form that keeps it, and what the other forms do. */
export const unshareFieldSchema = z.object({
    keepFieldId: z.string().trim().min(1).max(50),
    others: z.enum(['keep', 'remove']),
});

/** POST /shared-fields/:sharedFieldId/detach (CRM-549): the forms' copies that stop being shared (the rest stay). */
export const detachSharedFieldSchema = z.object({ fieldIds: z.array(z.string().trim().min(1).max(50)).min(1).max(50) });

export type CreateSharedFieldInput = z.infer<typeof createSharedFieldSchema>;
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type CreateOptionInput = z.infer<typeof createOptionSchema>;
export type UpdateOptionInput = z.infer<typeof updateOptionSchema>;
export type CreateFieldInput = z.infer<typeof createFieldSchema>;
export type UpdateFieldInput = z.infer<typeof updateFieldSchema>;
