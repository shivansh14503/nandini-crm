import { Router, type NextFunction, type Request, type Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { authenticate, forbidWhileImpersonating, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { createRateLimiter } from '../../middlewares/rateLimiter.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { HttpError } from '../../utils/httpError.js';
import { setAuthCookie } from '../auth/cookie.util.js';
import { impersonationService } from '../auth/impersonation.service.js';
import { leaverService } from '../mass-actions/leaver.service.js';
import { securityGroupService } from '../security-groups/securityGroup.service.js';
import { setUserSecurityGroupsSchema, type SetUserSecurityGroupsInput } from '../security-groups/securityGroup.validator.js';
import { userImportService } from './userAdmin.import.js';
import { userDetails } from './userAdmin.details.js';
import { userAdminService } from './userAdmin.service.js';
import {
    createUserSchema,
    listUsersQuerySchema,
    updateUserSchema,
    userIdParamSchema,
    userImportSchema,
    type CreateUserInput,
    type ListUsersQuery,
    type UpdateUserInput,
    type UserImportBody,
} from './userAdmin.validator.js';

/**
 * /api/admin/users (Admin › Users; roles holding the Users and security admin area). Bodies are strict (an unknown key
 * → 400). Every write is audited as the acting admin (User CREATE / UPDATE / STATUS_CHANGE / DELETE / INVITE_SENT) and drops the
 * user lookup caches. Admins never see or set a password: users set their own from a one-time emailed link
 * (auth/invite.service.ts).
 *
 *   GET    /                    ?search&status=active|inactive|all (active)&role&department&page&pageSize (≤ 100, 25)
 *                                → { success, data: AdminUserDto[], meta: { total, page, pageSize } }  by fullName, username
 *   GET    /meta                → { roles: [{ name, access, adminPanel, adminAreas, fullAdmin, allRecords, userCount }],
 *                                   departments: [{ name, userCount }], managers: [{ id, name, username, photoUrl }]
 *                                   (active, non-group), companyDomains }
 *   GET    /:id                 → AdminUserDto   404
 *   POST   /                    { username, firstName, lastName?, email, allowOtherDomain?, role, department?, jobTitle?,
 *                                 reportsToId?, mobile?, officePhone?, isGroupUser? }   (email required: the invite goes there)
 *                                → 201 { user: AdminUserDto (invitePending: true), invite: { status: sent | failed |
 *                                  mail_disabled, purpose, sentTo, expiresAt? , error? } }   (added even when the email failed)
 *                                409 DUPLICATE_RECORD (username | email) · 400 VALIDATION_ERROR · 400 INVALID_MANAGER
 *   POST   /import              (Bulk add from a sheet the browser parsed) { rows: [{ rowNumber, values: { firstName?, lastName?,
 *                                 email?, username?, role?, department?, jobTitle?, reportsTo?, mobile?, officePhone?,
 *                                 isGroupUser? } }] (1..200; cells text | number | null, ≤ 200 chars), defaultRole?,
 *                                 allowOtherDomain? (false; every row), fileName?, importId? (uuid: groups one import's
 *                                 requests in the audit; a row this import already added, same rowNumber, comes back
 *                                 as created with its user instead of being added again), dryRun (false) }
 *                                Each row follows Add user's rules; a blank username is made from the name (as the form
 *                                suggests it, de-duplicated); reportsTo is a username, email or full name of an active
 *                                non-group user or of an earlier row; isGroupUser Yes/No/True/False/1/0 (blank = No).
 *                                dryRun → { dryRun: true, total, ready, errors, rows: UserImportRowResult[] } (no writes)
 *                                else adds the ready rows in order, ≤ 10 per request (the dialog sends 5 at a time)
 *                                → { dryRun: false, total, created, failed, rows } with per-row outcome and invite
 *                                UserImportRowResult: { rowNumber, outcome: ready | error | created | failed, username,
 *                                fullName, email, role, department, reportsTo: { id | null, name } | null, isGroupUser,
 *                                errors: [{ field (column | row), message }], userId?, invite?: { status: sent | failed |
 *                                mail_disabled, error } }. A failed row never stops the others; nothing after the rows
 *                                are saved (caches, enrolment, an invite) fails the request, and invites stop after 15 s
 *                                (the rest: failed, "Resend invite"), as a slow mail server can take ~20 s per send.
 *                                Audited per user (CREATE, INVITE_SENT) and per request (Import IMPORT { entity: users,
 *                                fileName, total, created, failed, alreadyAdded? }), source IMPORT. 400
 *                                VALIDATION_ERROR (rows: > 200, > 10 when adding, or a rowNumber twice) ·
 *                                429 after 60 adding requests / 10 min per admin (dry runs aren't counted)
 *   PATCH  /:id                 { firstName?, lastName?, email?, allowOtherDomain?, role?, department?, jobTitle?, reportsToId?,
 *                                 mobile?, officePhone?, isGroupUser?, onLeave? } → AdminUserDto (+ signedOutSessions when the
 *                                 role changed: the user is signed out so the new role applies)
 *                                400 INVALID_MANAGER · 400 SELF_LOCKOUT · 400 LAST_ADMIN · 409 DUPLICATE_RECORD (email) · 404
 *   DELETE /:id                 (CRM-465) deletes a deactivated user who owns no records → { id, username }. Their sign-in
 *                                data, notifications, saved filters and mailbox row go; records and history keep the
 *                                username as text. Audited as User DELETE. 400 SELF_LOCKOUT · 400 USER_ACTIVE · 409
 *                                USER_HAS_RECORDS (move them with a transfer) · 409 USER_HAS_REPORTS · 409
 *                                USER_HAS_CALENDAR · 409 MASS_ACTION_RUNNING (their transfer) · 404
 *   POST   /:id/deactivate      optional { transfer?: { scope, owners } } (as POST /:id/transfer; no body / {} = deactivate only)
 *                                → AdminUserDto + { signedOutSessions, transfer: MassActionDto | null, transferError: { code,
 *                                message } | null }   400 SELF_LOCKOUT · 400 LAST_ADMIN · 404. A transfer is checked before
 *                                anything changes (its 400 / 403 answer, nobody is deactivated); one that can't start after
 *                                the deactivation (409 MASS_ACTION_RUNNING, MASS_ACTION_NOTHING) comes back as transferError.
 *   GET    /:id/details         (CRM-497, Admin › Users › Details, read-only; any Users admin, also for users they can't manage)
 *                                → { user: AdminUserDto, createdBy: { username, name, id | null } | null, deactivated: { at,
 *                                  by: { username, name, id | null } | null } | null, lastActivity: { at, label } | null,
 *                                  signIns: { days: 30, succeeded, failed }, activeSessions: number | null (no Redis),
 *                                  directReports: [{ id, name, isActive }], records: { total, open, modules: [{ module,
 *                                  label, all, open, series? }] }, latestTransfer: MassActionDto | null,
 *                                  changesToUser: AuditListItem[] (15, newest first), activity: AuditListItem[] (15, what
 *                                  they did, newest first) }   404
 *   GET    /:id/records         → { userId, username, fullName, isActive, modules: [{ module, label, plural, all, open,
 *                                series? (activities: repeating series), canTransfer, reason }], latestTransfer: MassActionDto | null }
 *                                What the user owns per module (leaver record transfer, SEC-11)   404
 *   POST   /:id/transfer        { scope: open | all, owners: { <module>: username } (≥ 1 of leads, opportunities, quotations,
 *                                contracts, tickets, organizations, contacts, referrals, activities) }
 *                                → 202 MassActionDto (module 'leaver'): moves an inactive user's records in one background run.
 *                                400 VALIDATION_ERROR (own records; user still active; owners.<module>: the leaver) ·
 *                                400 ASSIGNEE_NOT_ALLOWED / BAD_REQUEST (owners.<module>: not an active user) · 403 FORBIDDEN
 *                                (owners.<module>: no edit rights on it) · 400 MASS_ACTION_NOTHING · 400 MASS_ACTION_TOO_MANY
 *                                (> 50,000) · 409 MASS_ACTION_RUNNING · 404
 *   GET    /:id/transfer        → the user's latest transfer, MassActionDto with details (poll while queued / running)   404
 *   POST   /:id/transfer/cancel → MassActionDto (cancels the latest transfer)   409 MASS_ACTION_FINISHED · 404
 *   POST   /:id/activate        → AdminUserDto + { signedOutSessions: null }   409 DUPLICATE_RECORD (email) · 404
 *   PUT    /:id/security-groups { groupIds: number[] (≤ 500, the whole list) } → AdminUserDto (with securityGroups)
 *                                Sets the Admin › Security Groups the user is in. Audited per touched group (SecurityGroup
 *                                UPDATE membersAdded / membersRemoved) and on the user (UPDATE securityGroups { from, to }).
 *                                400 VALIDATION_ERROR (groupIds: unknown group, a new archived group, any new group for an
 *                                inactive user) · 404
 *   POST   /:id/unlock          ("Unlock account") ends a lock after too many wrong passwords and resets the count
 *                                → AdminUserDto (lockedUntil: null) + { unlocked } (false: nothing to clear)   404
 *                                Audited as ACCOUNT_UNLOCKED.
 *   Super Admin users (and the Super Admin role) can only be added, edited, deactivated, activated, unlocked, sent a link or put in groups by a
 *   Super Admin: 403 SUPER_ADMIN_ONLY otherwise. Likewise an admin who isn't a full admin can only do those to users whose
 *   role (before and after the change) holds no admin area they don't hold themselves: 403 ADMIN_AREA_NOT_HELD otherwise
 *   (SEC-10). SELF_LOCKOUT: a change of your own role that takes away any admin area you hold; LAST_ADMIN: no active full
 *   admin would be left.
 *   POST   /:id/send-invite     (no body) emails a new set-password link (72 h, single use) and stops the older ones:
 *                                the invite again for an Invited user ("Resend invite"), a password reset link otherwise
 *                                → { user: AdminUserDto, purpose: invite | reset, sentTo, expiresAt }
 *                                400 (own account: use My Profile) · 400 USER_INACTIVE · 400 NO_EMAIL · 404
 *                                502 INVITE_EMAIL_FAILED · 503 MAIL_DISABLED (message says why) · 429 after 20 / 10 min per admin
 *   POST   /:id/impersonate     (no body) "Sign in as" (SEC-11c): a new session as the user, for at most an hour and never
 *                                past the admin's own session; sets the cookie → AuthMeDto of the user with `impersonator:
 *                                { id, username, name }` (the admin). The user's session limit, last sign-in and lockout
 *                                count are untouched. Audited IMPERSONATE_START. 400 VALIDATION_ERROR (own account, deactivated,
 *                                invite pending, own session about to end) · 403 IMPERSONATION_FORBIDDEN (already signed in as
 *                                someone) · 403 SUPER_ADMIN_ONLY / ADMIN_AREA_NOT_HELD · 404 · 503 SERVICE_UNAVAILABLE (no
 *                                Redis) · 429 after 10 / 10 min per admin. POST /api/auth/impersonation/return ends it.
 */
const router = Router();
router.use(authenticate, requireAdminArea('users'));

const sendInviteLimiter = createRateLimiter({
    keyPrefix: 'ratelimit:admin-send-invite',
    max: 20,
    windowSeconds: 10 * 60,
    keyGenerator: (req: Request) => `user:${req.user?.id ?? 'unknown'}`,
    message: 'Too many emails sent. Please wait a few minutes.',
});

/** Bulk add's adding requests (≤ 10 users each, so ≤ 600 users and invite emails per 10 min); dry runs pass. */
const userImportLimiter = createRateLimiter({
    keyPrefix: 'ratelimit:admin-user-import',
    max: 60,
    windowSeconds: 10 * 60,
    keyGenerator: (req: Request) => `user:${req.user?.id ?? 'unknown'}`,
    message: 'Too many users added in a short time. Please wait a few minutes, then try the rest.',
});
const limitUserImportCommits = (req: Request, res: Response, next: NextFunction) =>
    (req.body as UserImportBody).dryRun ? next() : userImportLimiter(req, res, next);

/** "Sign in as": 10 per 10 minutes per admin. */
const impersonateLimiter = createRateLimiter({
    keyPrefix: 'ratelimit:admin-impersonate',
    max: 10,
    windowSeconds: 10 * 60,
    keyGenerator: (req: Request) => `user:${req.user?.id ?? 'unknown'}`,
    message: 'Too many sign-ins as other users. Please wait a few minutes.',
});

const idOf = (req: Request) => Number(req.params.id);

router.get('/', validateRequest({ query: listUsersQuerySchema }), async (req: Request, res: Response) => {
    const { data, meta } = await userAdminService.list(req.query as unknown as ListUsersQuery);
    res.status(StatusCodes.OK).json({ success: true, data, meta });
});

router.get('/meta', async (_req: Request, res: Response) => {
    sendSuccess(res, await userAdminService.meta());
});

// Before the /:id routes, like /meta.
router.post('/import', validateRequest({ body: userImportSchema }), limitUserImportCommits, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const result = await userImportService.import(requireUser(req), req.body as UserImportBody);
    sendSuccess(res, result, result.dryRun ? 'Rows checked' : `${result.created} ${result.created === 1 ? 'user' : 'users'} added`);
});

router.get('/:id', validateRequest({ params: userIdParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await userAdminService.get(idOf(req)));
});

router.post('/', validateRequest({ body: createUserSchema }), async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await userAdminService.create(requireUser(req), req.body as CreateUserInput), 'User added', StatusCodes.CREATED);
});

router.patch('/:id', validateRequest({ params: userIdParamSchema, body: updateUserSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await userAdminService.update(requireUser(req), idOf(req), req.body as UpdateUserInput), 'User updated');
});

router.post('/:id/deactivate', validateRequest({ params: userIdParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await leaverService.deactivate(requireUser(req), idOf(req), req.body), 'User deactivated');
});

router.delete('/:id', validateRequest({ params: userIdParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await leaverService.remove(requireUser(req), idOf(req)), 'User deleted');
});

router.get('/:id/details', validateRequest({ params: userIdParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await userDetails(requireUser(req), idOf(req)));
});

router.get('/:id/records', validateRequest({ params: userIdParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await leaverService.records(requireUser(req), idOf(req)));
});

router.post('/:id/transfer', validateRequest({ params: userIdParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await leaverService.transfer(requireUser(req), idOf(req), req.body), 'Record transfer started', StatusCodes.ACCEPTED);
});

router.get('/:id/transfer', validateRequest({ params: userIdParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await leaverService.latest(idOf(req)));
});

router.post('/:id/transfer/cancel', validateRequest({ params: userIdParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await leaverService.cancelLatest(requireUser(req), idOf(req)), 'Record transfer cancelled');
});

router.post('/:id/activate', validateRequest({ params: userIdParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await userAdminService.activate(requireUser(req), idOf(req)), 'User activated');
});

router.put('/:id/security-groups', validateRequest({ params: userIdParamSchema, body: setUserSecurityGroupsSchema }), async (req: Request, res: Response) => {
    const id = idOf(req);
    await securityGroupService.setUserGroups(requireUser(req), id, (req.body as SetUserSecurityGroupsInput).groupIds);
    sendSuccess(res, await userAdminService.get(id), 'Groups saved');
});

router.post('/:id/unlock', validateRequest({ params: userIdParamSchema }), async (req: Request, res: Response) => {
    const result = await userAdminService.unlock(requireUser(req), idOf(req));
    sendSuccess(res, result, result.unlocked ? 'Account unlocked' : 'Account was not locked');
});

router.post('/:id/send-invite', sendInviteLimiter, validateRequest({ params: userIdParamSchema }), async (req: Request, res: Response) => {
    const result = await userAdminService.sendInvite(requireUser(req), idOf(req));
    sendSuccess(res, result, result.purpose === 'invite' ? 'Invite sent' : 'Password reset link sent');
});

router.post('/:id/impersonate', forbidWhileImpersonating, impersonateLimiter, validateRequest({ params: userIdParamSchema }), async (req: Request, res: Response) => {
    if (!req.auth) throw HttpError.unauthorized();
    const result = await impersonationService.start(requireUser(req), req.auth, idOf(req), { ip: req.ip, userAgent: req.get('user-agent') });
    res.setHeader('Cache-Control', 'no-store');
    setAuthCookie(res, result.token, result.maxAgeMs);
    sendSuccess(res, result.user, `Signed in as ${result.user.fullName || result.user.username}`);
});

export default router;
