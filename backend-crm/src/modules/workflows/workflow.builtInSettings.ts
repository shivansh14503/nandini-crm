import type { prisma, TransactionClient } from '../../config/prisma.js';
import { HttpError, type ApiFieldError } from '../../utils/httpError.js';
import { closesLeadFromMeta } from '../leads/lead.rating.js';
import { CONVERTED_STATUS, IN_PROCESS_STATUS, NEW_STATUS } from '../leads/lead.validator.js';
import { REOPEN_STATUS } from '../email-to-ticket/emailToTicket.constants.js';
import { startingSalesStage } from '../opportunities/opportunity.approvalStage.js';
import { APPROVAL_PENDING_STAGE } from '../opportunities/opportunity.closedWon.js';
import { CLOSED_SALES_STAGES, QUOTE_SALES_STAGE } from '../opportunities/opportunity.validator.js';
import { TICKET_CLOSED_STATUSES } from '../tickets/ticket.validator.js';
import { builtInQuoteStagePairs, loadQuoteStageConfig } from '../quotations/quotation.stageRules.js';
import {
    BUILT_IN_RULES,
    parseBuiltInSettings,
    renameInBuiltInSettings,
    type BuiltInRuleInfo,
    type BuiltInSettingInfo,
    type BuiltInSettingValue,
    type BuiltInSettings,
} from './workflow.builtIn.js';

/**
 * The settings of built-in rules (CRM-642) against the dropdowns: what each offers, its built-in value, and the check
 * of what an admin saves. A setting equal to the built-in value is not stored, so it keeps following the built-in one.
 */

type Db = TransactionClient | typeof prisma;

export interface SettingOption {
    value: string;
    label: string;
}

/** A setting as the editor shows it: its value now, the built-in value, and the options to pick from. */
export interface BuiltInSettingDto extends BuiltInSettingInfo {
    value: BuiltInSettingValue;
    builtInValue: BuiltInSettingValue;
    options: SettingOption[];
    /** `optionMap`: the options of its right side. */
    toOptions: SettingOption[];
}

interface DropdownOptionRow {
    value: string;
    label: string;
    metaJson: string | null;
}

async function activeOptions(db: Db, categoryKey: string | undefined): Promise<DropdownOptionRow[]> {
    if (!categoryKey) return [];
    const category = await db.dropdownCategory.findUnique({
        where: { key: categoryKey },
        select: { deletedAt: true, options: { where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }], select: { value: true, label: true, metaJson: true } } },
    });
    return !category || category.deletedAt ? [] : category.options;
}

const metaOf = (json: string | null): unknown => {
    try {
        return json ? JSON.parse(json) : null;
    } catch {
        return null;
    }
};

const plain = (rows: DropdownOptionRow[]): SettingOption[] => rows.map((o) => ({ value: o.value, label: o.label }));

/** What a setting offers and its built-in value. */
async function settingChoices(db: Db, info: BuiltInRuleInfo, setting: BuiltInSettingInfo): Promise<Pick<BuiltInSettingDto, 'builtInValue' | 'options' | 'toOptions'>> {
    switch (`${info.key}:${setting.key}`) {
        case 'lead.inProcessOnEdit:status': {
            // Not New (where it starts), Converted (the Convert action's) or a status that closes the lead (needs a Customer Response).
            const options = (await activeOptions(db, setting.dropdown)).filter((o) => o.value !== NEW_STATUS && o.value !== CONVERTED_STATUS && !closesLeadFromMeta(metaOf(o.metaJson)));
            return { builtInValue: IN_PROCESS_STATUS, options: plain(options), toOptions: [] };
        }
        case 'quotation.advanceOpportunity:stage':
        case 'opportunity.approvalReturn:stage': {
            // An open stage people work in: Approval Pending is only for a deal whose request is waiting.
            const left: readonly string[] = [...CLOSED_SALES_STAGES, APPROVAL_PENDING_STAGE];
            const options = plain((await activeOptions(db, setting.dropdown)).filter((o) => !left.includes(o.value)));
            return { builtInValue: info.key === 'opportunity.approvalReturn' ? await startingSalesStage(db) : QUOTE_SALES_STAGE, options, toOptions: [] };
        }
        case 'opportunity.approvalPending:stage': {
            const closed: readonly string[] = CLOSED_SALES_STAGES;
            return { builtInValue: APPROVAL_PENDING_STAGE, options: plain((await activeOptions(db, setting.dropdown)).filter((o) => !closed.includes(o.value))), toOptions: [] };
        }
        case 'opportunity.quoteStages:stages': {
            const [config, from, to] = await Promise.all([loadQuoteStageConfig(db), activeOptions(db, setting.fromDropdown), activeOptions(db, setting.toDropdown)]);
            const revised = config.byRule.get('revised');
            return { builtInValue: builtInQuoteStagePairs(config), options: plain(from), toOptions: plain(to.filter((o) => o.value !== revised)) };
        }
        case 'ticket.reopenOnReply:status': {
            // An open status: not one that counts as finished work.
            return { builtInValue: REOPEN_STATUS, options: plain((await activeOptions(db, setting.dropdown)).filter((o) => !TICKET_CLOSED_STATUSES.includes(o.value))), toOptions: [] };
        }
        default:
            return { builtInValue: setting.kind === 'number' ? (setting.builtIn ?? 0) : setting.kind === 'option' ? '' : [], options: [], toOptions: [] };
    }
}

/** The rule's settings for the editor. */
export async function builtInSettingDtos(db: Db, info: BuiltInRuleInfo, settingsJson: string | null | undefined): Promise<BuiltInSettingDto[]> {
    const stored = parseBuiltInSettings(info, settingsJson);
    return Promise.all(
        info.settings.map(async (setting) => {
            const choices = await settingChoices(db, info, setting);
            return { ...setting, ...choices, value: stored[setting.key] ?? choices.builtInValue };
        }),
    );
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The settings an admin saved, checked against the dropdowns (400 with the setting at fault). Returns what to store:
 * only the settings that differ from the built-in value; null when none does.
 */
export async function checkedBuiltInSettings(db: Db, info: BuiltInRuleInfo, raw: Record<string, unknown>): Promise<string | null> {
    const sent = parseBuiltInSettings(info, JSON.stringify(raw));
    const errors: ApiFieldError[] = [];
    const out: BuiltInSettings = {};
    for (const setting of info.settings) {
        const value = sent[setting.key];
        if (value === undefined) continue;
        const choices = await settingChoices(db, info, setting);
        const has = (options: SettingOption[], v: string) => options.some((o) => o.value === v);
        if (typeof value === 'number') {
            const [min, max] = [setting.min ?? 0, setting.max ?? Number.MAX_SAFE_INTEGER];
            if (value < min || value > max) errors.push({ path: ['settings', setting.key], message: `"${setting.label}" must be ${min} to ${max}.` });
        } else if (typeof value === 'string') {
            if (!has(choices.options, value)) errors.push({ path: ['settings', setting.key], message: `Pick one of the options for "${setting.label}".` });
        } else {
            const seen = new Set<string>();
            value.forEach((pair, i) => {
                if (!has(choices.options, pair.from)) errors.push({ path: ['settings', setting.key, String(i), 'from'], message: `Pick a ${setting.fromLabel}.` });
                else if (seen.has(pair.from)) errors.push({ path: ['settings', setting.key, String(i), 'from'], message: `${pair.from} is listed twice.` });
                if (!has(choices.toOptions, pair.to)) errors.push({ path: ['settings', setting.key, String(i), 'to'], message: `Pick a ${setting.toLabel}.` });
                seen.add(pair.from);
            });
        }
        if (!same(value, choices.builtInValue)) out[setting.key] = value;
    }
    if (errors.length > 0) throw HttpError.badRequest(errors[0].message, errors);
    return Object.keys(out).length > 0 ? JSON.stringify(out) : null;
}

/** A renamed dropdown option (Admin › Dropdown Manager): the built-in rules' settings holding it follow. */
export async function renameOptionInBuiltInRules(tx: TransactionClient, dropdown: string, from: string, to: string): Promise<void> {
    const uses = BUILT_IN_RULES.filter((r) => r.settings.some((s) => s.dropdown === dropdown || s.fromDropdown === dropdown || s.toDropdown === dropdown));
    if (uses.length === 0) return;
    const rows = await tx.workflowRule.findMany({ where: { id: { in: uses.map((r) => r.id) }, settingsJson: { not: null } }, select: { id: true, settingsJson: true } });
    for (const row of rows) {
        const info = uses.find((r) => r.id === row.id) as BuiltInRuleInfo;
        const before = parseBuiltInSettings(info, row.settingsJson);
        const after = renameInBuiltInSettings(info, before, dropdown, from, to);
        // `updateMany`: `updatedAt` stays, so a rule open in an admin's editor still saves.
        if (!same(before, after)) await tx.workflowRule.updateMany({ where: { id: row.id }, data: { settingsJson: JSON.stringify(after) } });
    }
}
