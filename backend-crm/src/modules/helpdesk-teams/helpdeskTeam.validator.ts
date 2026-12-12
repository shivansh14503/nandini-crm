import { z } from 'zod';

/** Request shapes of /api/admin/helpdesk-teams (SVC-01). */

export const helpdeskTeamIdParamSchema = z.object({ id: z.coerce.number().int().positive() });

export const helpdeskTeamSaveSchema = z.strictObject({
    /** A user id (Admin › Users); null = no lead. */
    leadId: z.number().int().positive().nullable(),
    /** The team's support address; null = none. Stored lower-cased. */
    email: z.preprocess(
        (value) => (typeof value === 'string' ? value.trim().toLowerCase() || null : value),
        z.email({ error: 'Enter a valid email address.' }).max(120, { message: 'An email address cannot exceed 120 characters.' }).nullable(),
    ),
    /** SVC-02: mail to the address opens tickets and threads replies (needs the address). Left out = unchanged. */
    emailToTicket: z.boolean().optional(),
    /** SVC-02: a new email ticket's sender gets an acknowledgement. Left out = unchanged. */
    emailAcknowledge: z.boolean().optional(),
});

export type HelpdeskTeamSaveInput = z.infer<typeof helpdeskTeamSaveSchema>;
