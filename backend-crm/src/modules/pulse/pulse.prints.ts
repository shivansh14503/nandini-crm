import { z } from 'zod';
import { auditService } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { placeOf } from './pulse.places.js';
import { beatSchema, isRecorded } from './pulse.record.js';
import { loadPulse } from './pulse.setting.js';

/**
 * A page printed with the browser's own Print command (Pulse, CRM-731), which nothing else tells the server of. An entry of
 * the audit log beside the exports, at any hour of the day like those: PRINT on `PagePrint`, filed under the page's module.
 * The browser says only that its Print window was opened. A record's PDF that is printed is known from the PDF itself.
 */

export const printSchema = beatSchema.pick({ page: true, record: true });

/** POST /api/pulse/print. */
export async function notePrint(user: Pick<AuthUser, 'username'>, body: z.infer<typeof printSchema>): Promise<{ recording: boolean }> {
    const settings = await loadPulse();
    if (!isRecorded(settings)) return { recording: false };
    const { module, recordId } = placeOf(body.page, body.record, settings.record.pages);
    await auditService.enqueue({ entityType: 'PagePrint', entityId: module, action: 'PRINT', changedBy: user.username, changes: { module, ...(recordId ? { recordId } : {}) } });
    return { recording: true };
}
