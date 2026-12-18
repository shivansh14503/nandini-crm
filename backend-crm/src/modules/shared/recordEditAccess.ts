import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { canEditActivity, type ActivityAccessRow } from '../activities/activity.access.js';
import type { CrmModuleKey } from '../form-configs/formConfig.defaults.js';
import { canAccessTicket, type TicketAccessRow } from '../helpdesk-teams/helpdeskTeam.access.js';
import { canAccessRecord, canDo } from './accessControl.js';

/**
 * Records a user can't edit are view-only (CRM-489): when the role's Edit doesn't reach a record (Edit None, or Own /
 * Group and the record is someone else's), the user may open it and read it (its history, related lists, emails and
 * files already on it) but not change it or act for it: no edit, email, PDF, approval request or quote from it
 * (sub-opportunities follow their own permissions, CRM-639). The record's own update route already asks Edit; the action routes (customer email, record PDF, Send for
 * approval) ask it here, on the record they act on, scope-aware like the update.
 */

/** The owner columns the check reads (any record DTO carries them; tickets add their team, activities attendees). */
export type EditableRow = { assignedTo?: string | null; createdBy?: string | null } & Pick<TicketAccessRow, 'teamId'> & Pick<ActivityAccessRow, 'attendees'>;

/** The 403 message for an action on a record the user can only view. */
export const VIEW_ONLY_RECORD_MESSAGE = "You can only view this record. Your role doesn't let you edit it, so you can't email, print or change it.";

/** Whether `user` may edit `record` of `module`: the role's Edit at its scope (tickets: helpdesk team too). */
export function canEditRecord(user: AuthUser, module: CrmModuleKey, record: EditableRow): boolean {
    if (module === 'tickets') return canAccessTicket(user, record, 'edit');
    if (module === 'activities') return canEditActivity(user, record);
    // Products have no owner: the module's Edit decides.
    if (module === 'products') return canDo(user, 'products', 'edit');
    return canAccessRecord(user, record, module, 'edit');
}

/** Throws 403 unless `user` may edit `record` of `module` (call it after the record loaded with the user's access). */
export function assertRecordEditable(user: AuthUser, module: CrmModuleKey, record: EditableRow): void {
    if (!canEditRecord(user, module, record)) throw HttpError.forbidden(VIEW_ONLY_RECORD_MESSAGE);
}
