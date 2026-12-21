import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import {
    optionalLongText,
    createdWithinDaysQuery,
    csvQuery,
    customFieldsSchema,
    enumWithDefault,
    optionalAmountString,
    optionalPercentString,
    optionalText,
    requiredText,
} from '../../validators/common.js';

// Option lists from frontend-crm/src/types/product.types.ts (Product Category is open-ended there).
export const PRODUCT_TYPES = ['Product', 'Software', 'Service', 'Bundle', 'Subscription', 'License', 'Other'] as const;
export const TAX_RATES = ['0%', '5%', '12%', '18%', '28%'] as const;

/** The fixed `product_status` options. Only Admins change a product's Status; only Active products go on new line items. */
export const PRODUCT_STATUSES = ['Active', 'Inactive'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];
export const ACTIVE_PRODUCT_STATUS: ProductStatus = 'Active';
export const INACTIVE_PRODUCT_STATUS: ProductStatus = 'Inactive';
/** Contract Create's Yes: the product's Contract Title is offered in the contract form's Contract Title list (CRM-458, CRM-466). */
export const CONTRACT_CREATE_YES = 'Yes';
/**
 * The fixed `product_max_discount` options (CRM-669): how the Discount Policy checks a quotation / opportunity line with
 * the product. Follow the policy: the saver's role limit; No limit: never checked (nor its MSP); Own limit: the
 * product's Maximum Discount (%) in place of the role's line limit.
 */
export const MAX_DISCOUNT_OPTIONS = ['Follow the policy', 'No limit', 'Own limit'] as const;
export type MaxDiscountOption = (typeof MAX_DISCOUNT_OPTIONS)[number];
export const FOLLOW_DISCOUNT_POLICY: MaxDiscountOption = 'Follow the policy';
export const NO_DISCOUNT_LIMIT: MaxDiscountOption = 'No limit';
export const OWN_DISCOUNT_LIMIT: MaxDiscountOption = 'Own limit';
/** Whether a stored status is Active (ignoring case and spaces, as the default SQL Server collation compares). */
export const isActiveProductStatus = (status: string | null | undefined): boolean =>
    (status ?? '').trim().toLowerCase() === ACTIVE_PRODUCT_STATUS.toLowerCase();

/**
 * `ProductFormData` (frontend-crm/src/validations/product.schema.ts) plus numeric checks on the price strings. Contract
 * Title (shown, required and emptied by Contract Create Yes) and MSP within MRP are the form's Field Rules (CRM-607).
 */
export const productInputSchema = z
    .object({
        productName: requiredText('Product Name', L.organizationName).min(2, {
            message: 'Product Name must be at least 2 characters.',
        }),
        hsnCode: optionalText('HSN Code', L.hsn),
        // One option of the shared Product Category dropdown (shared_product_category), as on leads / opportunities.
        productCategory: optionalText('Product Category', L.option),
        // Type / tax rate are admin-customizable (product_* dropdown categories).
        type: optionalText('Type', 30),
        // An option of the Manufacturer dropdown (product_manufacturer) or a new name, which saving adds to it.
        manufacturer: optionalText('Manufacturer', L.personName),
        taxRate: optionalText('Tax Rate', 10),
        discount: optionalPercentString('Discount'),
        cost: optionalAmountString('Cost'),
        mrp: optionalAmountString('MRP'),
        msp: optionalAmountString('MSP'),
        contractCreate: enumWithDefault('Contract Create', ['Yes', 'No'], 'No'),
        // CRM-466: the title a contract for this product takes; required with Contract Create = Yes, dropped with No.
        contractTitle: optionalText('Contract Title', L.option),
        // CRM-537: Yes shows the opportunity line item's Tally Serial No.
        showTallySerial: enumWithDefault('Show Tally Serial No', ['Yes', 'No'], 'No'),
        // CRM-391 / CRM-445 / CRM-537: Yes makes a shown Tally Serial No required at every save.
        tallySerialRequired: enumWithDefault('Tally Serial Required', ['Yes', 'No'], 'No'),
        // CRM-443: Yes lets that line hold several Tally Serial Nos.
        multipleTallySerials: enumWithDefault('Multiple Tally Serials', ['Yes', 'No'], 'No'),
        // CRM-669: the Discount Policy's line limit for this product. Maximum Discount (%) is shown, required and
        // emptied by Maximum Discount through the form's Field Rules.
        maxDiscount: enumWithDefault('Maximum Discount', MAX_DISCOUNT_OPTIONS, FOLLOW_DISCOUNT_POLICY),
        maxDiscountPercent: optionalPercentString('Maximum Discount (%)'),
        description: optionalLongText(),
        termsAndConditions: optionalLongText(),
        status: enumWithDefault('Status', PRODUCT_STATUSES, ACTIVE_PRODUCT_STATUS),
        /** Asked when a product is made Inactive; stored with the date and the admin (product.service.ts). */
        inactivityReason: optionalLongText(),
        customFields: customFieldsSchema,
    });

export type ProductInput = z.infer<typeof productInputSchema>;

/** `GET /api/products/manufacturers`: names containing `search` (all when empty), at most `limit`. */
export const manufacturerQuerySchema = z.object({
    search: z.string().trim().max(100).optional().catch(undefined),
    limit: z.coerce.number().int().min(1).max(200).catch(50).default(50),
});

/** List filters on top of page / limit / search / sort. */
export const productListQuerySchema = z.object({
    productCategory: csvQuery,
    type: csvQuery,
    status: csvQuery,
    createdWithinDays: createdWithinDaysQuery,
    /** `used`: on at least one opportunity line item the viewer can see; `unused`: on none (product.usage.ts). */
    usage: z.enum(['used', 'unused']).optional(),
});

export const PRODUCT_SORT_FIELDS = [
    'createdAt',
    'updatedAt',
    'productName',
    'productCode',
    'productCategory',
    'type',
    'manufacturer',
    'mrp',
    'cost',
] as const;
