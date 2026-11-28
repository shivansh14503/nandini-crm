import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';

/** Dropdowns behind the Organizations list's Distributor / End User pills. */
export const NATURE_OF_BUSINESS_CATEGORY = 'org_nature_of_business';
export const CUSTOMER_TYPE_CATEGORY = 'org_customer_type';
/** The End User pill's option (a Customer Type value, matched case-insensitively, as the screen's `find('End User')`). */
const END_USER_VALUE = 'end user';

type Categories = Pick<FormConfigsPayload, 'categories'>;

/** Active option values of a dropdown, in admin order (as `activeOptionValues` in the frontend). */
function activeOptionValues(configs: Categories, categoryKey: string): string[] {
    const category = configs.categories.find((c) => c.key === categoryKey);
    return (category?.options ?? [])
        .filter((o) => o.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((o) => o.value);
}

/**
 * The options the Distributor and End User pills follow, as OrganizationsMasterView picks them from
 * `useDropdownPillOptions`: the first active Nature of Business option whose value mentions "distributor", and the
 * active Customer Type option "End User" (any case). Undefined while the option is gone (the pill is hidden and the
 * list shows "All").
 */
export function organizationPillOptions(configs: Categories): { distributor?: string; endUser?: string } {
    return {
        distributor: activeOptionValues(configs, NATURE_OF_BUSINESS_CATEGORY).find((v) => /distributor/i.test(v)),
        endUser: activeOptionValues(configs, CUSTOMER_TYPE_CATEGORY).find((v) => v.toLowerCase() === END_USER_VALUE),
    };
}
