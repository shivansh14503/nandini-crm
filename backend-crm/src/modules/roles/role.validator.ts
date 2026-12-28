import { z } from 'zod';
import { ADMIN_AREA_KEYS, type AdminAreaKey } from './adminAreas.js';
import { PULSE_VIEWS } from './pulseRights.js';

/** Request schemas of /api/admin/roles (Admin › Roles). Bodies are strict: an unknown key is refused (400). */

export const ROLE_NAME_MAX_LENGTH = 50;

const tidy = (value: unknown) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value);

const name = z.preprocess(
    tidy,
    z
        .string({ error: 'Role Name is required.' })
        .min(1, { message: 'Role Name is required.' })
        .max(ROLE_NAME_MAX_LENGTH, { message: `Role Name cannot exceed ${ROLE_NAME_MAX_LENGTH} characters.` }),
);

const description = z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() || null : value),
    // Long text: no character limit (NVARCHAR(MAX)).
    z.string().nullable(),
);

/**
 * The admin areas the role holds (SEC-10): a list of area keys (empty = no admin access), or null = full admin (every
 * area, including areas added later). Wins over `adminPanel`, which older clients still send.
 */
const adminAreas = z.array(z.enum(ADMIN_AREA_KEYS, { error: 'Pick admin areas from the list.' })).nullable();

/** Most rows one export may hold (DAT-05): a whole number from 1 to 1,000,000, or null for only the system limit. */
export const MAX_EXPORT_ROW_LIMIT = 1_000_000;
const exportRowLimit = z
    .number({ error: 'Export limit must be a number of rows.' })
    .int({ message: 'Export limit must be a whole number of rows.' })
    .min(1, { message: 'Export limit must be at least 1 row.' })
    .max(MAX_EXPORT_ROW_LIMIT, { message: 'Export limit cannot exceed 1,000,000 rows.' })
    .nullable();

/** Whose activity the role sees in Pulse and whether it may export it and see their location (roles/pulseRights.ts). */
const pulse = z.strictObject({ view: z.enum(PULSE_VIEWS, { error: 'Pick whose activity the role sees.' }), export: z.boolean(), location: z.boolean() });

/** Any object; `normalizePermissions` makes it complete and consistent. */
const permissions = z.record(z.string(), z.record(z.string(), z.string()));

export const createRoleSchema = z.strictObject({
    name,
    description: description.optional(),
    adminAreas: adminAreas.optional(),
    /** Older clients: true = full admin, false = no admin access (ignored when `adminAreas` is sent). */
    adminPanel: z.boolean().optional(),
    permissions,
    exportRowLimit: exportRowLimit.optional(),
    pulse: pulse.optional(),
});

export const updateRoleSchema = z.strictObject({
    name: name.optional(),
    description: description.optional(),
    adminAreas: adminAreas.optional(),
    /** Older clients: true = full admin, false = no admin access (ignored when `adminAreas` is sent). */
    adminPanel: z.boolean().optional(),
    permissions: permissions.optional(),
    exportRowLimit: exportRowLimit.optional(),
    pulse: pulse.optional(),
});

export const deleteRoleSchema = z.object({
    /** Where the role's users move (required when it has any). */
    reassignTo: z.coerce.number().int().positive().optional(),
});

export const roleIdParamSchema = z.object({ id: z.coerce.number().int().positive() });

export type CreateRoleInput = z.infer<typeof createRoleSchema>;
export type UpdateRoleInput = z.infer<typeof updateRoleSchema>;
export type DeleteRoleInput = z.infer<typeof deleteRoleSchema>;

/**
 * The admin areas a create / update asks for: `adminAreas` when sent (null = full admin), else the older clients'
 * `adminPanel` (true = full admin, false = none), else undefined (a create then gets none, an update keeps the role's).
 * On an update, `adminPanel: true` for a role that already opens the admin panel keeps its areas, so an older client
 * saving other fields doesn't turn some areas into full admin. Pure.
 */
export function requestedAdminAreas(
    input: { adminAreas?: AdminAreaKey[] | null; adminPanel?: boolean },
    current?: { adminPanel: boolean },
): AdminAreaKey[] | null | undefined {
    if (input.adminAreas !== undefined) return input.adminAreas;
    if (input.adminPanel === undefined) return undefined;
    if (!input.adminPanel) return [];
    return current?.adminPanel ? undefined : null;
}
