import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import { optionalPhone, optionalText, requiredPersonName, requiredPhone } from '../../validators/common.js';
import { clearable } from '../profile/profile.validator.js';
import { userGroupIdsSchema } from '../security-groups/securityGroup.validator.js';
import { normalizeUserEmail, USER_EMAIL_MAX_LENGTH } from '../users/userEmail.service.js';
import { ROLE_NAME_MAX_LENGTH } from './roles.js';
import { normalizeUsername, usernameIssue } from './username.js';

/** Request schemas of /api/admin/users (Admin › Users). Bodies are strict: an unknown key is refused (400). */

export const DEPARTMENT_MAX_LENGTH = 50;
export const JOB_TITLE_MAX_LENGTH = 100;
export const ADMIN_USERS_MAX_PAGE_SIZE = 100;
export const ADMIN_USERS_DEFAULT_PAGE_SIZE = 25;
/** Rows one bulk add (POST /import) may check at once: the dialog's whole sheet. */
export const MAX_USER_IMPORT_ROWS = 200;
/**
 * Rows one non-dry-run POST /import may add: each costs a bcrypt hash, a locked transaction and a synchronous invite
 * email, so the dialog sends 5 per request and the server refuses more than this. A slow mail server can still hold a
 * request for a minute or more (each send may wait ~20 s per step), so the server stops sending invites after
 * USER_IMPORT_INVITE_BUDGET_MS, the dialog gives an add request 2 minutes, and a batch sent again (same `importId`)
 * reports the rows already added instead of adding them twice (`UserImportRows`).
 */
export const MAX_USER_IMPORT_COMMIT_ROWS = 10;
export const ADMIN_USER_STATUSES = ['active', 'inactive', 'all'] as const;
export type AdminUserStatus = (typeof ADMIN_USER_STATUSES)[number];

/** Trimmed with inner runs of spaces collapsed ("Sales   Manager" → "Sales Manager"). */
const tidy = (value: unknown) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value);

/** A label the admin picks or types (role, department, job title): tidied, non-blank, at most `max`. */
const label = (field: string, max: number) =>
    z.preprocess(
        tidy,
        z
            .string({ error: `${field} is required.` })
            .min(1, { message: `${field} is required.` })
            .max(max, { message: `${field} cannot exceed ${max} characters.` }),
    );

const username = z
    .string({ error: 'Username is required.' })
    .superRefine((value, ctx) => {
        const issue = usernameIssue(value);
        if (issue) ctx.addIssue({ code: 'custom', message: issue });
    })
    .transform(normalizeUsername);

/** An address under the company email rule (users/userEmail.service.ts): missing = unchanged, '' / null = none. */
const email = z
    .preprocess(
        (value) => (value === undefined ? undefined : normalizeUserEmail(value)),
        z
            .email({ message: 'Enter a valid email address.' })
            .max(USER_EMAIL_MAX_LENGTH, { message: `Email cannot exceed ${USER_EMAIL_MAX_LENGTH} characters.` })
            .nullable(),
    )
    .optional();

const userId = (field: string) => z.number({ error: `${field} must be a user id.` }).int({ message: `${field} must be a user id.` }).positive({ message: `${field} must be a user id.` });

const flag = (field: string) => z.boolean({ error: `${field} must be true or false.` });

/** A new user's work email: required, since their invite link is emailed there. */
const inviteEmail = z.preprocess(
    (value) => (value === undefined || value === null ? '' : normalizeUserEmail(value) ?? ''),
    z
        .string()
        .min(1, { message: 'Work email is required: the invite to set a password is sent there.' })
        .pipe(z.email({ message: 'Enter a valid email address.' }).max(USER_EMAIL_MAX_LENGTH, { message: `Email cannot exceed ${USER_EMAIL_MAX_LENGTH} characters.` })),
);

/** Fields an admin may set on create and edit. */
const editable = {
    firstName: requiredPersonName('First Name', L.personName),
    lastName: clearable(requiredPersonName('Last Name', L.personName)),
    email,
    /** Lets the admin save an address outside the company domains (e.g. a consultant's own domain). */
    allowOtherDomain: flag('Allow another domain').optional(),
    role: label('Role', ROLE_NAME_MAX_LENGTH),
    department: clearable(label('Department', DEPARTMENT_MAX_LENGTH)),
    jobTitle: clearable(label('Job title', JOB_TITLE_MAX_LENGTH)),
    reportsToId: clearable(userId('Reports to')),
    /** Required (CRM-482). On edit a key left out keeps the saved value, but it can't be cleared. */
    mobile: requiredPhone('Mobile'),
    officePhone: clearable(optionalPhone('Office Phone')),
    isGroupUser: flag('Group user').optional(),
};

/**
 * POST /api/admin/users. A new user is active and Invited: no password is set or shown here, they choose one from the
 * link emailed to `email` (required).
 */
export const createUserSchema = z.strictObject({
    username,
    ...editable,
    email: inviteEmail,
    /** Security groups to put the new user in (active groups only), saved with the user (CRM-499). */
    groupIds: userGroupIdsSchema.optional(),
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

/** PATCH /api/admin/users/:id. Keys left out stay as they are; the username never changes. */
export const updateUserSchema = z.strictObject({
    ...editable,
    firstName: editable.firstName.optional(),
    role: editable.role.optional(),
    mobile: editable.mobile.optional(),
    onLeave: flag('On leave').optional(),
    /** The user's whole list of security groups, saved with the other fields (CRM-499). Left out: unchanged. */
    groupIds: userGroupIdsSchema.optional(),
});
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const userIdParamSchema = z.object({ id: z.coerce.number({ error: 'Invalid user id.' }).int().positive({ message: 'Invalid user id.' }) });

const optionalFilter = (max: number) => z.preprocess(tidy, z.string().max(max).optional()).transform((value) => value || undefined);

/** GET /api/admin/users. Unknown or bad values fall back to the defaults rather than failing the list. */
export const listUsersQuerySchema = z.object({
    search: optionalFilter(100).catch(undefined),
    status: z.enum(ADMIN_USER_STATUSES).catch('active').default('active'),
    role: optionalFilter(ROLE_NAME_MAX_LENGTH).catch(undefined),
    department: optionalFilter(DEPARTMENT_MAX_LENGTH).catch(undefined),
    page: z.coerce.number().int().min(1).catch(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(ADMIN_USERS_MAX_PAGE_SIZE).catch(ADMIN_USERS_DEFAULT_PAGE_SIZE).default(ADMIN_USERS_DEFAULT_PAGE_SIZE),
});
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

/** A spreadsheet cell: text or a number (Excel stores phone numbers as numbers), trimmed; null / blank = ''. */
const importCell = z
    .union([z.string(), z.number(), z.null()], { error: 'Cells must be text or numbers.' })
    .transform((value) => (value === null ? '' : String(value).trim()))
    .pipe(z.string().max(200, { message: 'Cells cannot exceed 200 characters.' }));

/** The sheet columns bulk add reads (the dialog maps the file's headers onto them). */
export const USER_IMPORT_FIELDS = [
    'firstName',
    'lastName',
    'email',
    'username',
    'role',
    'department',
    'jobTitle',
    'reportsTo',
    'mobile',
    'officePhone',
    'isGroupUser',
] as const;
export type UserImportField = (typeof USER_IMPORT_FIELDS)[number];

/**
 * POST /api/admin/users/import (Admin › Users › Bulk add). `dryRun` checks the rows (the dialog's Check step, up to
 * MAX_USER_IMPORT_ROWS); otherwise the rows are added, at most MAX_USER_IMPORT_COMMIT_ROWS per request (the dialog
 * sends the ready rows in chunks, all with the same `importId`; sending a chunk again with it doesn't add a row
 * twice). `defaultRole` fills rows without a role;
 * `allowOtherDomain` applies to every row (the Add user drawer's checkbox).
 */
export const userImportSchema = z
    .strictObject({
        rows: z
            .array(
                z.strictObject({
                    rowNumber: z.number({ error: 'rowNumber must be a whole number.' }).int({ message: 'rowNumber must be a whole number.' }).min(1, { message: 'rowNumber must be 1 or more.' }),
                    values: z.strictObject(Object.fromEntries(USER_IMPORT_FIELDS.map((key) => [key, importCell.optional()])) as Record<UserImportField, z.ZodOptional<typeof importCell>>),
                }),
                { error: 'rows must be an array.' },
            )
            .min(1, { message: 'There are no rows to add.' })
            .max(MAX_USER_IMPORT_ROWS, { message: `At most ${MAX_USER_IMPORT_ROWS} users can be added at once.` }),
        defaultRole: z
            .preprocess((value) => (value === null || tidy(value) === '' ? undefined : tidy(value)), z.string().max(ROLE_NAME_MAX_LENGTH, { message: `Role cannot exceed ${ROLE_NAME_MAX_LENGTH} characters.` }).optional())
            .optional(),
        allowOtherDomain: flag('Allow another domain').default(false),
        fileName: optionalText('File name', 255),
        // Lower case: the row lock (sp_getapplock) compares names in binary, the unique key ignores case.
        importId: z
            .uuid({ message: 'importId must be a UUID.' })
            .transform((id) => id.toLowerCase())
            .optional(),
        dryRun: flag('dryRun').default(false),
    })
    .superRefine((body, ctx) => {
        if (!body.dryRun && body.rows.length > MAX_USER_IMPORT_COMMIT_ROWS) {
            ctx.addIssue({ code: 'custom', path: ['rows'], message: `Send at most ${MAX_USER_IMPORT_COMMIT_ROWS} rows per request when adding users.` });
        }
        // The row number names the row in the results and, with `importId`, keeps a batch sent again from adding it twice.
        if (new Set(body.rows.map((r) => r.rowNumber)).size !== body.rows.length) {
            ctx.addIssue({ code: 'custom', path: ['rows'], message: 'Each row needs its own rowNumber.' });
        }
    });
export type UserImportBody = z.infer<typeof userImportSchema>;
export type UserImportRow = UserImportBody['rows'][number];
