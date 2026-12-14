/**
 * The Commission a new opportunity starts on (CRM-495): the admin's default option of the Commission dropdown
 * (Form Builder › Dropdowns ☆), as the opportunity form pre-selects it, or none when the admin set no default. The
 * create form, Convert Lead, imports and API creates all start from it, so nothing stores a Commission nobody chose.
 */
import type { OpportunityInput } from './opportunity.validator.js';

/** The parts of the form configuration (`formConfigService.getAllConfigs`) the default is read from. */
export interface CommissionDropdownConfigs {
    categories: readonly { key: string; options: readonly { value: string; isActive: boolean; isDefault: boolean }[] }[];
}

export const COMMISSION_CATEGORY_KEY = 'opportunity_commission';

type CommissionOption = OpportunityInput['commission'];
const isCommissionOption = (value: string): value is NonNullable<CommissionOption> => value === 'Yes' || value === 'No';

/** The admin's default Commission option, or undefined when the dropdown has none (the field starts empty). */
export function commissionDefaultFrom(configs: CommissionDropdownConfigs): CommissionOption {
    const category = configs.categories.find((c) => c.key === COMMISSION_CATEGORY_KEY);
    const value = category?.options.find((o) => o.isActive && o.isDefault)?.value;
    return value && isCommissionOption(value) ? value : undefined;
}

/**
 * Reads the default from the cached form configuration. Call it before a write's transaction (never inside one), as
 * `loadQuotationDropdownDefaults` does.
 */
export async function loadCommissionDefault(): Promise<CommissionOption> {
    const { formConfigService } = await import('../form-configs/formConfig.service.js');
    return commissionDefaultFrom(await formConfigService.getAllConfigs(true));
}
