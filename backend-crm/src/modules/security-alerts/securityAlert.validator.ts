import { z } from 'zod';
import { optionalLongText } from '../../validators/common.js';
import { SECURITY_ALERT_STATUSES } from './rules.js';

/** `GET /api/admin/audit-logs/alerts?status&page&pageSize`: `status` left out (or `all`) = every alert. */
export const alertListQuerySchema = z.object({
    status: z
        .enum([...SECURITY_ALERT_STATUSES, 'all'], { error: `status must be one of: ${SECURITY_ALERT_STATUSES.join(', ')}, all.` })
        .optional()
        .transform((value) => (value === 'all' ? undefined : value)),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type AlertListQuery = z.infer<typeof alertListQuerySchema>;

export const alertIdParamSchema = z.object({
    id: z.coerce.number({ error: 'id must be an alert id.' }).int('id must be an alert id.').positive('id must be an alert id.'),
});

/** `POST /alerts/:id/resolve { note? }`: the resolution note is long text (no limit). */
export const resolveAlertBodySchema = z.object({ note: optionalLongText() });
