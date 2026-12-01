import { z } from 'zod';
import { requiredLongText } from '../../validators/common.js';

/** A CRM module key (`leads`, `partner-companies`) or `general` for texts that aren't about a record. */
export const mergeFieldsModuleParamSchema = z.object({ module: z.string().trim().min(1).max(40) });

/** POST …/preview: the text (no length limit, like every long text) and optionally a record to fill it from. */
export const mergePreviewSchema = z.object({
    text: requiredLongText('Text'),
    recordId: z.string().trim().min(1).max(50).optional(),
});
