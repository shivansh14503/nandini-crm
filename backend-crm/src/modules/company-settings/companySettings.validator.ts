import { z } from 'zod';
import { assetUploadSchema } from '../pdf/pdfTemplate.validator.js';

/** PUT /api/company-settings: the month the financial year starts (1-12, 4 = April). */
export const saveCompanySettingsSchema = z.object({
    fyStartMonth: z
        .number({ error: 'Pick the month the financial year starts.' })
        .int({ message: 'Pick the month the financial year starts.' })
        .min(1, { message: 'Pick the month the financial year starts.' })
        .max(12, { message: 'Pick the month the financial year starts.' }),
});

export type SaveCompanySettingsInput = z.infer<typeof saveCompanySettingsSchema>;

/** PUT /api/company-settings/logo: an image as base64 (a data: URI is accepted), PNG / JPEG / WebP, at most 1 MB. */
export const companyLogoUploadSchema = assetUploadSchema.omit({ key: true });
