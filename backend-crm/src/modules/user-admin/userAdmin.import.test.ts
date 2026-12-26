import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AuditEntry } from '../../services/audit.service.js';
import { currentAuditOrigin } from '../../services/auditContext.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import type { InviteSendOutcome } from '../auth/invite.service.js';
import { FULL_ADMIN_AREAS, NO_ADMIN_AREAS, type AdminAreaGrant } from '../roles/adminAreas.js';
import { normalizeRole } from '../roles/roleDefaults.js';
import {
    classifyUserImportRows,
    createUserImportService,
    describeRowError,
    importedRowsWhere,
    INVITE_MESSAGES,
    readGroupUserCell,
    USER_IMPORT_INVITE_BUDGET_MS,
    type ImportedUserRow,
    type UserImportContext,
    type UserImportInvite,
    type UserImportOptions,
} from './userAdmin.import.js';
import { SUPER_ADMIN_ONLY_MESSAGE } from './userAdmin.rules.js';
import { IMPORT_ID_IN_USE_MESSAGE, importRowOwnedBy, type CreatedUserRecord, type UserImportRowKey } from './userAdmin.service.js';
import { MAX_USER_IMPORT_COMMIT_ROWS, userImportSchema, type CreateUserInput, type UserImportBody, type UserImportRow } from './userAdmin.validator.js';

const HR: AuthUser = { id: 7, username: 'hr', role: 'HR Admin' };

const grants = new Map<string, AdminAreaGrant>(
    (
        [
            ['Super Admin', FULL_ADMIN_AREAS],
            ['HR Admin', { fullAdmin: false, areas: ['users'] }],
            ['Company Admin', { fullAdmin: false, areas: ['company'] }],
            ['Sales Executive', NO_ADMIN_AREAS],
            ['Service Engineer', NO_ADMIN_AREAS],
        ] as const
    ).map(([name, grant]) => [normalizeRole(name), grant]),
);

function context(overrides: Partial<UserImportContext> = {}): UserImportContext {
    return {
        actorRole: HR.role,
        grants,
        roleNames: ['Super Admin', 'HR Admin', 'Company Admin', 'Sales Executive', 'Service Engineer'],
        takenUsernames: new Set(['rajesh.kumar', 'hr', 'old.leaver']),
        heldEmails: new Map([
            ['rajesh@nandini.com', { username: 'rajesh.kumar', fullName: 'Rajesh Kumar' }],
            ['meena@nandini.com', { username: 'meena', fullName: 'Meena Iyer' }],
            ['meena.s@nandini.com', { username: 'meena.s', fullName: 'Meena Iyer' }],
        ]),
        managers: [
            { id: 11, username: 'rajesh.kumar', fullName: 'Rajesh Kumar', email: 'rajesh@nandini.com' },
            { id: 12, username: 'meena', fullName: 'Meena Iyer', email: 'meena@nandini.com' },
            { id: 13, username: 'meena.s', fullName: 'Meena Iyer', email: 'meena.s@nandini.com' },
        ],
        departments: ['Sales', 'Service'],
        companyDomains: ['nandini.com'],
        ...overrides,
    };
}

let nextRow = 2;
/** Every row has a mobile (required, CRM-482) unless the test gives one, blank included. */
const row = (values: UserImportRow['values'], rowNumber = nextRow++): UserImportRow => ({ rowNumber, values: { mobile: '9811234567', ...values } });
const person = (first: string, last: string, extra: UserImportRow['values'] = {}, rowNumber?: number) =>
    row({ firstName: first, lastName: last, email: `${first}.${last}@nandini.com`.toLowerCase(), role: 'Sales Executive', ...extra }, rowNumber);

const OPTIONS: UserImportOptions = { allowOtherDomain: false };
const classify = (rows: UserImportRow[], ctx = context(), options = OPTIONS) => classifyUserImportRows(rows, ctx, options).map((c) => c.result);
const errorsOf = (r: { errors: { field: string; message: string }[] }, field: string) => r.errors.filter((e) => e.field === field).map((e) => e.message);

describe('classifyUserImportRows', () => {
    it('a row without a mobile is refused on Mobile (CRM-482)', () => {
        const [blank] = classify([person('Asha', 'Rao', { mobile: '' })]);
        assert.equal(blank.outcome, 'error');
        assert.deepEqual(errorsOf(blank, 'mobile'), ['Mobile is required.']);
    });

    it('a ready row: name-cased, canonical role and department, username made from the name', () => {
        const [r] = classifyUserImportRows([row({ firstName: 'asha', lastName: 'rao', email: ' Asha.Rao@Nandini.com ', role: 'sales executive', department: 'SALES', jobTitle: ' Field   Engineer ' })], context(), OPTIONS);
        assert.equal(r.result.outcome, 'ready');
        assert.deepEqual(r.result.errors, []);
        assert.equal(r.result.fullName, 'Asha Rao');
        assert.equal(r.result.email, 'asha.rao@nandini.com');
        assert.equal(r.result.username, 'asha.rao');
        assert.equal(r.result.role, 'Sales Executive');
        assert.equal(r.result.department, 'Sales');
        assert.equal(r.result.isGroupUser, false);
        assert.equal(r.input?.username, 'asha.rao');
        assert.equal(r.input?.firstName, 'Asha');
        assert.equal(r.input?.jobTitle, 'Field Engineer');
        assert.equal(r.input?.allowOtherDomain, false);
    });

    it('a blank username is made from the name and skips usernames taken by users and earlier rows', () => {
        const rows = classify([
            row({ firstName: 'Rajesh', lastName: 'Kumar', email: 'rk2@nandini.com', role: 'Sales Executive' }),
            row({ firstName: 'Rajesh', lastName: 'Kumar', email: 'rk3@nandini.com', role: 'Sales Executive' }),
            row({ firstName: 'System', email: 'sys@nandini.com', role: 'Sales Executive' }),
        ]);
        assert.deepEqual(
            rows.map((r) => [r.outcome, r.username]),
            [
                ['ready', 'rajesh.kumar2'],
                ['ready', 'rajesh.kumar3'],
                ['ready', 'system2'],
            ],
        );
    });

    it('a typed username follows the username rules and must be free (any status) and not used further up', () => {
        const rows = classify([
            person('Asha', 'Rao', { username: 'Old.Leaver' }),
            person('Ravi', 'Rao', { username: ' R.Rao ' }),
            person('Raj', 'Rao', { username: 'r.rao' }),
            person('Ram', 'Rao', { username: 'x' }),
        ]);
        assert.deepEqual(errorsOf(rows[0], 'username'), ['The username "old.leaver" is already taken.']);
        assert.equal(rows[1].outcome, 'ready');
        assert.equal(rows[1].username, 'r.rao');
        assert.deepEqual(errorsOf(rows[2], 'username'), [`Row ${rows[1].rowNumber} already uses the username "r.rao".`]);
        assert.deepEqual(errorsOf(rows[3], 'username'), ['Username must be at least 3 characters.']);
    });

    it('a name that gives no username asks for one', () => {
        const [r] = classify([row({ firstName: 'राहुल', email: 'rahul@nandini.com', role: 'Sales Executive' })]);
        assert.equal(r.outcome, 'error');
        assert.deepEqual(errorsOf(r, 'username'), ['Add a username: none can be made from this name.']);
    });

    it('first name and email are required; an email used further up the sheet is refused', () => {
        const rows = classify([
            row({ lastName: 'Rao', email: '', role: 'Sales Executive' }),
            person('Asha', 'Rao'),
            row({ firstName: 'Asha', lastName: 'R', email: 'ASHA.RAO@nandini.com', role: 'Sales Executive' }),
        ]);
        assert.deepEqual(errorsOf(rows[0], 'firstName'), ['First Name is required.']);
        assert.deepEqual(errorsOf(rows[0], 'email'), ['Work email is required: the invite to set a password is sent there.']);
        assert.equal(rows[1].outcome, 'ready');
        assert.deepEqual(errorsOf(rows[2], 'email'), [`Row ${rows[1].rowNumber} already uses this email.`]);
    });

    it('an email held by an active non-group user is refused, naming them', () => {
        const [r] = classify([row({ firstName: 'Raj', email: 'Rajesh@nandini.com', role: 'Sales Executive' })]);
        assert.deepEqual(errorsOf(r, 'email'), ['Rajesh Kumar (rajesh.kumar) already uses this email.']);
    });

    it('group-user rows are exempt from email uniqueness', () => {
        const rows = classify([
            row({ firstName: 'Support', lastName: 'Desk', email: 'rajesh@nandini.com', role: 'Service Engineer', isGroupUser: 'Yes' }),
            row({ firstName: 'Sales', lastName: 'Desk', email: 'rajesh@nandini.com', role: 'Sales Executive', isGroupUser: 'TRUE' }),
            row({ firstName: 'Asha', email: 'desk@nandini.com', role: 'Sales Executive' }),
            row({ firstName: 'Ops', lastName: 'Desk', email: 'desk@nandini.com', role: 'Sales Executive', isGroupUser: '1' }),
        ]);
        assert.deepEqual(
            rows.map((r) => [r.outcome, r.isGroupUser]),
            [
                ['ready', true],
                ['ready', true],
                ['ready', false],
                ['ready', true],
            ],
        );
    });

    it('company domains apply unless another domain is allowed', () => {
        const rows = [row({ firstName: 'Asha', email: 'asha@gmail.com', role: 'Sales Executive' }, 2)];
        assert.deepEqual(errorsOf(classify(rows)[0], 'email'), ['Use a company address (@nandini.com), or allow another domain.']);
        const [allowed] = classifyUserImportRows(rows, context(), { allowOtherDomain: true });
        assert.equal(allowed.result.outcome, 'ready');
        assert.equal(allowed.input?.allowOtherDomain, true);
        // As Add user: with no company domains set, every address needs "allow another domain".
        assert.equal(classify(rows, context({ companyDomains: [] }))[0].outcome, 'error');
        assert.equal(classify(rows, context({ companyDomains: [] }), { allowOtherDomain: true })[0].outcome, 'ready');
    });

    it('the default role fills rows without one; a role is required', () => {
        const rows = [row({ firstName: 'Asha', email: 'asha@nandini.com' }, 2), row({ firstName: 'Ravi', email: 'ravi@nandini.com', role: 'Service Engineer' }, 3)];
        const withDefault = classify(rows, context(), { allowOtherDomain: false, defaultRole: 'sales executive' });
        assert.deepEqual(
            withDefault.map((r) => [r.outcome, r.role]),
            [
                ['ready', 'Sales Executive'],
                ['ready', 'Service Engineer'],
            ],
        );
        assert.deepEqual(errorsOf(classify(rows)[0], 'role'), ['Role is required.']);
    });

    it('an unknown role is refused', () => {
        const [r] = classify([person('Asha', 'Rao', { role: 'Wizard' })]);
        assert.deepEqual(errorsOf(r, 'role'), ['"Wizard" is not a role. Pick one from the list (Admin › Roles).']);
        assert.equal(r.role, 'Wizard');
    });

    it('SEC-10: a Super Admin role (and a role with admin areas the actor lacks) is refused for a non-Super Admin', () => {
        const rows = classify([person('Asha', 'Rao', { role: 'super admin' }), person('Ravi', 'Rao', { role: 'Company Admin' }), person('Raj', 'Rao', { role: 'HR Admin' })]);
        assert.deepEqual(errorsOf(rows[0], 'role'), [SUPER_ADMIN_ONLY_MESSAGE]);
        assert.match(errorsOf(rows[1], 'role')[0], /You can only give or manage admin access you hold yourself/);
        assert.equal(rows[2].outcome, 'ready');
        const asSuper = classify([person('Asha', 'Rao', { role: 'Super Admin' }, 2)], context({ actorRole: 'Super Admin' }));
        assert.equal(asSuper[0].outcome, 'ready');
    });

    it('reports to: a user by username, email or full name; an ambiguous name is refused', () => {
        const rows = classify([
            person('A', 'One', { reportsTo: 'RAJESH.KUMAR' }),
            person('B', 'Two', { reportsTo: 'meena.s@nandini.com' }),
            person('C', 'Three', { reportsTo: ' rajesh   kumar ' }),
            person('D', 'Four', { reportsTo: 'Meena Iyer' }),
            person('E', 'Five', { reportsTo: 'Nobody Here' }),
        ]);
        assert.deepEqual(rows[0].reportsTo, { id: 11, name: 'Rajesh Kumar' });
        assert.deepEqual(rows[1].reportsTo, { id: 13, name: 'Meena Iyer' });
        assert.deepEqual(rows[2].reportsTo, { id: 11, name: 'Rajesh Kumar' });
        assert.deepEqual(errorsOf(rows[3], 'reportsTo'), ['Two people are called Meena Iyer: use their username or email.']);
        assert.deepEqual(errorsOf(rows[4], 'reportsTo'), ['No active user matches "Nobody Here": use their username, email or full name.']);
    });

    it('reports to: an earlier row may be the manager; a later row, a group row or the row itself may not', () => {
        const sheet = [
            person('Kiran', 'Shah', {}, 2),
            person('Lata', 'Shah', { reportsTo: 'kiran shah' }, 3),
            person('Mohan', 'Shah', { reportsTo: 'nina.shah@nandini.com' }, 4),
            person('Nina', 'Shah', {}, 5),
            row({ firstName: 'Front', lastName: 'Desk', email: 'front@nandini.com', role: 'Sales Executive', isGroupUser: 'yes' }, 6),
            person('Om', 'Shah', { reportsTo: 'front.desk' }, 7),
            person('Pia', 'Shah', { reportsTo: 'Pia Shah' }, 8),
        ];
        const classified = classifyUserImportRows(sheet, context(), OPTIONS);
        const rows = classified.map((c) => c.result);
        assert.equal(rows[1].outcome, 'ready');
        assert.deepEqual(rows[1].reportsTo, { id: null, name: 'Kiran Shah' });
        assert.deepEqual(classified[1].manager, { kind: 'row', rowNumber: 2 });
        assert.deepEqual(errorsOf(rows[2], 'reportsTo'), ['nina.shah@nandini.com is further down the sheet: put managers above the people who report to them.']);
        assert.deepEqual(errorsOf(rows[5], 'reportsTo'), ['A shared (group) login cannot be a manager.']);
        assert.deepEqual(errorsOf(rows[6], 'reportsTo'), ['A user cannot report to themselves.']);
    });

    it('reports to: a full name or address the row shares with someone else is looked up, not taken as the row itself', () => {
        const ctx = context({ managers: [...context().managers, { id: 20, username: 'amit', fullName: 'Amit Shah', email: 'amit@nandini.com' }] });
        const rows = classify(
            [
                // A namesake: the row itself counts, so the name is ambiguous (not "cannot report to themselves").
                person('Amit', 'Shah', { reportsTo: 'Amit Shah' }),
                // A group login sharing its manager's address reports to that manager.
                row({ firstName: 'Sales', lastName: 'Desk', email: 'rajesh@nandini.com', role: 'Sales Executive', isGroupUser: 'Yes', reportsTo: 'Rajesh@nandini.com' }),
                // Nobody else has the address or username: the row itself.
                person('Pia', 'Shah', { reportsTo: 'pia.shah@nandini.com' }),
                person('Ria', 'Shah', { reportsTo: 'RIA.SHAH' }),
            ],
            ctx,
        );
        assert.deepEqual(errorsOf(rows[0], 'reportsTo'), ['Two people are called Amit Shah: use their username or email.']);
        assert.equal(rows[1].outcome, 'ready');
        assert.deepEqual(rows[1].reportsTo, { id: 11, name: 'Rajesh Kumar' });
        assert.deepEqual(errorsOf(rows[2], 'reportsTo'), ['A user cannot report to themselves.']);
        assert.deepEqual(errorsOf(rows[3], 'reportsTo'), ['A user cannot report to themselves.']);
    });

    it('reports to: an address held by an earlier group row and an earlier person names the person', () => {
        const desk = (rowNumber: number) => row({ firstName: 'Front', lastName: 'Desk', email: 'desk@nandini.com', role: 'Sales Executive', isGroupUser: 'Yes' }, rowNumber);
        const classified = classifyUserImportRows(
            [desk(2), row({ firstName: 'Asha', lastName: 'Rao', email: 'desk@nandini.com', role: 'Sales Executive' }, 3), person('Om', 'Rao', { reportsTo: 'DESK@nandini.com' }, 4)],
            context(),
            OPTIONS,
        );
        assert.equal(classified[2].result.outcome, 'ready');
        assert.deepEqual(classified[2].manager, { kind: 'row', rowNumber: 3 });
        assert.deepEqual(classified[2].result.reportsTo, { id: null, name: 'Asha Rao' });
        // Only a group row holds it: still refused.
        const groupOnly = classify([desk(2), person('Om', 'Rao', { reportsTo: 'desk@nandini.com' }, 3)]);
        assert.deepEqual(errorsOf(groupOnly[1], 'reportsTo'), ['A shared (group) login cannot be a manager.']);
    });

    it('reports to: an earlier row that has problems is named as such', () => {
        const rows = classify([person('Kiran', 'Shah', { role: 'Wizard' }, 2), person('Lata', 'Shah', { reportsTo: 'Kiran Shah' }, 3)]);
        assert.deepEqual(errorsOf(rows[1], 'reportsTo'), ["Kiran Shah (row 2) has problems and won't be added: fix that row first, or leave Reports to blank."]);
    });

    it('phone cells: a number from Excel becomes +91…, a bad one is refused', () => {
        const body = userImportSchema.parse({ rows: [{ rowNumber: 2, values: { firstName: 'Asha', email: 'asha@nandini.com', role: 'Sales Executive', mobile: 9811234567, officePhone: '12' } }], dryRun: true });
        const [r] = classifyUserImportRows(body.rows, context(), OPTIONS);
        assert.equal(errorsOf(r.result, 'mobile').length, 0);
        assert.deepEqual(errorsOf(r.result, 'officePhone'), ['Office Phone must be a valid phone number with country code (e.g. +919811234567).']);
        const [ok] = classifyUserImportRows([{ rowNumber: 2, values: { ...body.rows[0].values, officePhone: '' } }], context(), OPTIONS);
        assert.equal(ok.input?.mobile, '+919811234567');
        assert.equal(ok.input?.officePhone, null);
    });

    it('a Group User cell must be yes / no', () => {
        assert.deepEqual(['Yes', 'no', 'TRUE', 'false', '1', '0', '', undefined, 'maybe', 'Y'].map(readGroupUserCell), [true, false, true, false, true, false, false, false, 'invalid', 'invalid']);
        const [r] = classify([person('Asha', 'Rao', { isGroupUser: 'maybe' })]);
        assert.deepEqual(errorsOf(r, 'isGroupUser'), ['Group User must be Yes or No.']);
    });

    it('a department typed in another case takes the existing (or an earlier row’s) spelling', () => {
        const rows = classify([person('Asha', 'Rao', { department: 'service' }), person('Ravi', 'Rao', { department: 'Field Ops' }), person('Raj', 'Rao', { department: 'FIELD OPS' })]);
        assert.deepEqual(
            rows.map((r) => r.department),
            ['Service', 'Field Ops', 'Field Ops'],
        );
    });

    it('first and last name together must fit', () => {
        const [r] = classify([person('A'.repeat(60), 'B'.repeat(60))]);
        assert.equal(r.outcome, 'error');
        assert.deepEqual(errorsOf(r, 'lastName'), ['First and last name together cannot exceed 99 characters.']);
    });
});

describe('userImportSchema', () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ rowNumber: i + 2, values: { firstName: `User ${i}` } }));

    it('refuses more than MAX_USER_IMPORT_COMMIT_ROWS rows when adding, but not in a dry run', () => {
        const adding = userImportSchema.safeParse({ rows: rows(MAX_USER_IMPORT_COMMIT_ROWS + 1) });
        assert.equal(adding.success, false);
        assert.deepEqual(adding.error?.issues.map((i) => i.path), [['rows']]);
        assert.equal(userImportSchema.safeParse({ rows: rows(MAX_USER_IMPORT_COMMIT_ROWS) }).success, true);
        assert.equal(userImportSchema.safeParse({ rows: rows(MAX_USER_IMPORT_COMMIT_ROWS + 1), dryRun: true }).success, true);
        assert.equal(userImportSchema.safeParse({ rows: rows(201), dryRun: true }).success, false);
    });

    it('refuses two rows with the same rowNumber', () => {
        const twice = userImportSchema.safeParse({ rows: [{ rowNumber: 2, values: { firstName: 'A' } }, { rowNumber: 2, values: { firstName: 'B' } }] });
        assert.equal(twice.success, false);
        assert.deepEqual(twice.error?.issues.map((i) => [i.path, i.message]), [[['rows'], 'Each row needs its own rowNumber.']]);
    });

    it('is strict, trims cells and defaults the flags', () => {
        assert.equal(userImportSchema.safeParse({ rows: rows(1), extra: 1 }).success, false);
        assert.equal(userImportSchema.safeParse({ rows: [{ rowNumber: 2, values: { nickname: 'x' } }] }).success, false);
        const body = userImportSchema.parse({ rows: [{ rowNumber: 2, values: { firstName: '  Asha ', mobile: 9811234567, lastName: null } }] });
        assert.deepEqual(body.rows[0].values, { firstName: 'Asha', mobile: '9811234567', lastName: '' });
        assert.equal(body.dryRun, false);
        assert.equal(body.allowOtherDomain, false);
        assert.equal(userImportSchema.safeParse({ rows: rows(1), importId: 'not-a-uuid' }).success, false);
        // Lower case, so a re-sent batch takes the same row lock whatever case the id came in.
        assert.equal(userImportSchema.parse({ rows: rows(1), importId: '5B0C8F3E-9D7A-4A51-8A4B-2F6C1D9E0A11' }).importId, '5b0c8f3e-9d7a-4a51-8a4b-2f6c1d9e0a11');
        assert.equal(userImportSchema.parse({ rows: rows(1), defaultRole: '  ' }).defaultRole, undefined);
        assert.equal(userImportSchema.parse({ rows: rows(1), defaultRole: ' Sales   Executive ' }).defaultRole, 'Sales Executive');
    });
});

describe('describeRowError', () => {
    it('maps Add user answers to columns', () => {
        assert.deepEqual(describeRowError(new HttpError('This manager is inactive.', 400, { code: 'INVALID_MANAGER', errors: [{ message: 'This manager is inactive.', path: ['reportsToId'] }] })), [
            { field: 'reportsTo', message: 'This manager is inactive.' },
        ]);
        assert.deepEqual(describeRowError(new HttpError('Server busy, try again.', 503, { code: 'SERVER_BUSY' })), [{ field: 'row', message: 'Server busy, try again.' }]);
    });
});

// ── Adding ───────────────────────────────────────────────────────────────────

interface StoredRow {
    record: CreatedUserRecord;
    input: CreateUserInput & { reportsToId?: number | null };
    invite: UserImportInvite | null;
    /** The admin whose import added it (`Users.createdBy`). */
    createdBy: string;
}

function setup(
    opts: {
        failOn?: Record<string, HttpError>;
        invite?: (email: string) => InviteSendOutcome;
        ctx?: Partial<UserImportContext>;
        /** A double that throws instead of answering. */
        throwIn?: { invite?: (username: string) => boolean; caches?: boolean; reconcile?: boolean; audit?: boolean };
        /** Milliseconds each invite takes on the double clock. */
        inviteMs?: number;
        /** UserImportRows shared between calls (a batch sent again). */
        store?: Map<string, StoredRow>;
        /** The rows were saved by an overlapping request after this one read the context and looked them up. */
        racing?: boolean;
    } = {},
) {
    const created: (CreateUserInput & { reportsToId?: number | null })[] = [];
    const calls: string[] = [];
    const audits: AuditEntry[] = [];
    const origins: (string | undefined)[] = [];
    const granted: string[][] = [];
    const runs: { id: string; rows: number; created: number; failed: number; fileName?: string | null; user: { id: number; username: string } }[] = [];
    const store = opts.store ?? new Map<string, StoredRow>();
    const keyOf = (k: UserImportRowKey) => `${k.importId}:${k.rowNumber}`;
    let clock = 0;
    const service = createUserImportService({
        // A user saved by an earlier call is in the database now: taken username, held email, a possible manager.
        loadContext: async () => {
            const base = context(opts.ctx);
            const saved = opts.racing ? [] : [...store.values()].map((s) => s.record);
            return {
                ...base,
                takenUsernames: new Set([...base.takenUsernames, ...saved.map((r) => r.username)]),
                heldEmails: new Map([...base.heldEmails, ...saved.filter((r) => !r.isGroupUser).map((r) => [r.email, { username: r.username, fullName: r.fullName }] as const)]),
                managers: [...base.managers, ...saved.filter((r) => !r.isGroupUser).map((r) => ({ id: r.id, username: r.username, fullName: r.fullName, email: r.email }))],
            };
        },
        findImported: async (actor, importId, rowNumbers) =>
            new Map(
                (opts.racing ? [] : rowNumbers).flatMap((n) => {
                    const s = store.get(keyOf({ importId, rowNumber: n }));
                    // As `importedRowsWhere`: only rows whose user this admin created.
                    if (!s || s.createdBy !== actor.username) return [];
                    const seen: ImportedUserRow = {
                        userId: s.record.id,
                        username: s.record.username,
                        email: s.record.email,
                        fullName: s.record.fullName,
                        role: s.input.role,
                        department: s.input.department ?? null,
                        isGroupUser: s.record.isGroupUser,
                        reportsTo: null,
                        invite: s.invite,
                    };
                    return [[n, seen] as const];
                }),
            ),
        createRecord: async (actor, input, ctx): Promise<CreatedUserRecord> => {
            origins.push(currentAuditOrigin()?.requestId);
            const before = store.get(keyOf(ctx.importRow));
            if (before) {
                // As createUserRecord under the row lock.
                if (!importRowOwnedBy(before.createdBy, actor)) throw new HttpError(IMPORT_ID_IN_USE_MESSAGE, 409, { code: 'IMPORT_ID_IN_USE' });
                return { ...before.record, replayed: true };
            }
            const failure = opts.failOn?.[input.username];
            if (failure) throw failure;
            created.push(input);
            calls.push(`create:${input.username}`);
            const record = { id: 101 + store.size, username: input.username, email: input.email, firstName: input.firstName, fullName: input.firstName, isGroupUser: input.isGroupUser ?? false, role: input.role, adminGrant: NO_ADMIN_AREAS };
            store.set(keyOf(ctx.importRow), { record, input, invite: null, createdBy: actor.username });
            return record;
        },
        recordInvite: async (key, invite) => {
            const s = store.get(keyOf(key));
            if (s) s.invite = invite;
        },
        invalidateCaches: async () => {
            calls.push('invalidate');
            if (opts.throwIn?.caches) throw new Error('Redis is down');
        },
        loadEnrolmentContext: async () => {
            calls.push('enrolment-context');
            return { providers: [], companyDomains: [], fakeOn: false } as never;
        },
        reconcile: async (username, _reason, options) => {
            calls.push(`reconcile:${username}:${options.context ? 'shared' : 'own'}`);
            if (opts.throwIn?.reconcile) throw new Error('calendar down');
        },
        sendInvite: async (_actor, user) => {
            calls.push(`invite:${user.username}`);
            clock += opts.inviteMs ?? 0;
            if (opts.throwIn?.invite?.(user.username)) throw new Error('EmailLog claim failed');
            return opts.invite?.(user.email) ?? { status: 'sent', purpose: 'invite', sentTo: user.email, expiresAt: '2026-12-05T00:00:00.000Z' };
        },
        audit: async (entry) => {
            audits.push(entry);
            if (opts.throwIn?.audit) throw new Error('audit down');
        },
        noteAdminGrants: async (_actor, users) => {
            granted.push(users.map((u) => u.username));
        },
        recordRun: async (batch) => {
            runs.push({ id: batch.id, rows: batch.rows, created: batch.created, failed: batch.failed, fileName: batch.fileName, user: batch.user });
        },
        origin: () => ({ requestId: 'req-1', source: 'UI' }),
        now: () => clock,
    });
    return { service, created, calls, audits, origins, store, granted, runs };
}

const body = (rows: UserImportRow[], extra: Partial<UserImportBody> = {}): UserImportBody => ({ rows, allowOtherDomain: false, dryRun: false, ...extra });
const IMPORT_ID = '5b0c8f3e-9d7a-4a51-8a4b-2f6c1d9e0a11';

describe('userImportService.import', () => {
    it('a dry run writes nothing', async () => {
        const { service, calls, audits } = setup();
        const result = await service.import(HR, body([person('Asha', 'Rao', {}, 2), person('Ravi', 'Rao', { role: 'Wizard' }, 3)], { dryRun: true }));
        assert.deepEqual({ dryRun: result.dryRun, total: result.total, ready: 'ready' in result && result.ready, errors: 'errors' in result && result.errors }, { dryRun: true, total: 2, ready: 1, errors: 1 });
        assert.deepEqual(calls, []);
        assert.deepEqual(audits, []);
    });

    it('a row that fails does not stop the others; after-commit steps run once, in order', async () => {
        const taken = new HttpError('The username "ravi.rao" is already taken.', 409, { code: 'DUPLICATE_RECORD', errors: [{ message: 'The username "ravi.rao" is already taken.', path: ['username'] }] });
        const { service, calls, audits, origins } = setup({ failOn: { 'ravi.rao': taken } });
        const result = await service.import(
            HR,
            body([person('Asha', 'Rao', {}, 2), person('Ravi', 'Rao', {}, 3), person('Raj', 'Rao', { role: 'Wizard' }, 4), person('Uma', 'Rao', {}, 5)], { importId: IMPORT_ID, fileName: 'people.xlsx' }),
        );
        assert.equal(result.dryRun, false);
        assert.deepEqual(
            result.rows.map((r) => [r.rowNumber, r.outcome]),
            [
                [2, 'created'],
                [3, 'failed'],
                [4, 'failed'],
                [5, 'created'],
            ],
        );
        assert.deepEqual(result.rows[1].errors, [{ field: 'username', message: 'The username "ravi.rao" is already taken.' }]);
        assert.equal(result.rows[2].errors[0].field, 'role');
        assert.deepEqual(calls, ['create:asha.rao', 'create:uma.rao', 'invalidate', 'enrolment-context', 'reconcile:asha.rao:shared', 'reconcile:uma.rao:shared', 'invite:asha.rao', 'invite:uma.rao']);
        assert.ok(origins.every((o) => o === IMPORT_ID));
        assert.deepEqual(audits, [
            { entityType: 'Import', entityId: IMPORT_ID, action: 'IMPORT', changedBy: 'hr', changes: { entity: 'users', fileName: 'people.xlsx', total: 4, created: 2, failed: 2 } },
        ]);
        assert.equal('created' in result && result.created, 2);
        assert.equal(result.rows[0].userId, 101);
    });

    it('adds each batch to the import history run (DAT-04); a batch sent again counts only what it added', async () => {
        const store = new Map<string, StoredRow>();
        const first = setup({ store });
        await first.service.import(HR, body([person('Asha', 'Rao', {}, 2), person('Raj', 'Rao', { role: 'Wizard' }, 3)], { importId: IMPORT_ID, fileName: 'people.xlsx' }));
        assert.deepEqual(first.runs, [{ id: IMPORT_ID, rows: 2, created: 1, failed: 1, fileName: 'people.xlsx', user: { id: HR.id, username: 'hr' } }]);
        const again = setup({ store });
        await again.service.import(HR, body([person('Asha', 'Rao', {}, 2), person('Uma', 'Rao', {}, 4)], { importId: IMPORT_ID }));
        assert.deepEqual(again.runs.map((r) => [r.rows, r.created, r.failed]), [[1, 1, 0]]);
        // A dry run is not an import.
        const dry = setup();
        await dry.service.import(HR, body([person('Asha', 'Rao', {}, 2)], { dryRun: true }));
        assert.deepEqual(dry.runs, []);
    });

    it('tells the security alerts once per request about the users it added (SEC-12), never about replayed rows', async () => {
        const store = new Map<string, StoredRow>();
        const first = setup({ store });
        await first.service.import(HR, body([person('Asha', 'Rao', {}, 2), person('Uma', 'Rao', {}, 3)], { importId: IMPORT_ID }));
        assert.deepEqual(first.granted, [['asha.rao', 'uma.rao']]);
        const again = setup({ store });
        await again.service.import(HR, body([person('Asha', 'Rao', {}, 2), person('Uma', 'Rao', {}, 3)], { importId: IMPORT_ID }));
        assert.deepEqual(again.granted, []);
    });

    it('records each invite outcome; the user stays added', async () => {
        const { service } = setup({
            invite: (email) =>
                email.startsWith('ravi')
                    ? { status: 'failed', purpose: 'invite', sentTo: email, error: 'The mail server did not accept the email.' }
                    : email.startsWith('raj')
                      ? { status: 'mail_disabled', purpose: 'invite', sentTo: email, error: 'Email is turned off.' }
                      : { status: 'sent', purpose: 'invite', sentTo: email, expiresAt: '2026-12-05T00:00:00.000Z' },
        });
        const result = await service.import(HR, body([person('Asha', 'Rao', {}, 2), person('Ravi', 'Rao', {}, 3), person('Raj', 'Rao', {}, 4)]));
        assert.deepEqual(
            result.rows.map((r) => [r.outcome, r.invite]),
            [
                ['created', { status: 'sent', error: null }],
                ['created', { status: 'failed', error: 'The mail server did not accept the email.' }],
                ['created', { status: 'mail_disabled', error: 'Email is turned off.' }],
            ],
        );
    });

    it('a manager added further up in the same request is used by id; one that failed fails the row', async () => {
        const boom = new HttpError('Server busy.', 503, { code: 'SERVER_BUSY' });
        const { service, created } = setup({ failOn: { 'kiran.shah': boom } });
        const result = await service.import(
            HR,
            body([person('Lata', 'Shah', {}, 2), person('Mohan', 'Shah', { reportsTo: 'lata.shah' }, 3), person('Kiran', 'Shah', {}, 4), person('Nina', 'Shah', { reportsTo: 'Kiran Shah' }, 5), person('Om', 'Shah', { reportsTo: 'meena' }, 6)]),
        );
        const lata = result.rows[0];
        assert.equal(lata.outcome, 'created');
        assert.equal(created.find((c) => c.username === 'mohan.shah')?.reportsToId, lata.userId);
        assert.deepEqual(result.rows[1].reportsTo, { id: lata.userId, name: 'Lata Shah' });
        assert.equal(result.rows[2].outcome, 'failed');
        assert.deepEqual(result.rows[3].errors, [{ field: 'reportsTo', message: "Kiran Shah (row 4) was not added, so this user can't report to them yet." }]);
        assert.equal(created.find((c) => c.username === 'om.shah')?.reportsToId, 12);
    });

    it('nothing added: no after-commit steps, still one summary', async () => {
        const { service, calls, audits } = setup();
        const result = await service.import(HR, body([person('Raj', 'Rao', { role: 'Wizard' }, 2)]));
        assert.deepEqual(result.rows.map((r) => r.outcome), ['failed']);
        assert.deepEqual(calls, []);
        assert.equal(audits.length, 1);
    });
    it('a batch sent again with the same import id reports the rows already added, without adding or inviting anyone twice', async () => {
        const store = new Map<string, StoredRow>();
        const sheet = [
            person('Asha', 'Rao', {}, 2),
            // A group login with a blank username: re-checked, it would get "sales.team2" and a second account.
            row({ firstName: 'Sales', lastName: 'Team', email: 'sales@nandini.com', role: 'Sales Executive', isGroupUser: 'Yes' }, 3),
            person('Ravi', 'Rao', { reportsTo: 'asha.rao' }, 4),
        ];
        const first = setup({ store });
        const one = await first.service.import(HR, body(sheet, { importId: IMPORT_ID }));
        // The answer was lost to a timeout: the dialog sends the same batch again.
        const again = setup({ store });
        const two = await again.service.import(HR, body(sheet, { importId: IMPORT_ID }));
        assert.equal(store.size, 3);
        assert.deepEqual(again.created, []);
        assert.deepEqual(again.calls, []);
        const view = (r: { rowNumber: number; outcome: string; userId?: number; username: string | null; invite?: unknown }) => [r.rowNumber, r.outcome, r.userId, r.username, r.invite];
        assert.deepEqual(two.rows.map(view), one.rows.map(view));
        assert.deepEqual(two.rows.map((r) => r.username), ['asha.rao', 'sales.team', 'ravi.rao']);
        assert.equal('created' in two && two.created, 3);
        assert.deepEqual(again.audits[0].changes, { entity: 'users', fileName: undefined, total: 3, created: 0, failed: 0, alreadyAdded: 3 });
    });

    it('a batch sent again after the first try stopped before the invites: added rows say so, the rest are added and invited', async () => {
        const store = new Map<string, StoredRow>();
        await setup({ store }).service.import(HR, body([person('Asha', 'Rao', {}, 2), person('Uma', 'Rao', {}, 3)], { importId: IMPORT_ID }));
        for (const s of store.values()) s.invite = null;
        const again = setup({ store });
        const result = await again.service.import(HR, body([person('Asha', 'Rao', {}, 2), person('Uma', 'Rao', {}, 3), person('Ravi', 'Rao', { reportsTo: 'asha.rao' }, 4)], { importId: IMPORT_ID }));
        assert.deepEqual(
            result.rows.map((r) => [r.rowNumber, r.outcome, r.invite]),
            [
                [2, 'created', { status: 'failed', error: INVITE_MESSAGES.unknown }],
                [3, 'created', { status: 'failed', error: INVITE_MESSAGES.unknown }],
                [4, 'created', { status: 'sent', error: null }],
            ],
        );
        assert.deepEqual(again.created.map((c) => [c.username, c.reportsToId]), [['ravi.rao', result.rows[0].userId]]);
        assert.deepEqual(again.calls.filter((c) => c.startsWith('invite:')), ['invite:ravi.rao']);
    });

    it('a row an overlapping try saved meanwhile is reported as added, not added again or invited', async () => {
        const store = new Map<string, StoredRow>();
        await setup({ store }).service.import(HR, body([person('Asha', 'Rao', {}, 2)], { importId: IMPORT_ID }));
        const again = setup({ store, racing: true });
        const result = await again.service.import(HR, body([person('Asha', 'Rao', {}, 2)], { importId: IMPORT_ID }));
        assert.deepEqual(
            result.rows.map((r) => [r.outcome, r.userId, r.invite]),
            [['created', 101, { status: 'failed', error: INVITE_MESSAGES.unknown }]],
        );
        assert.deepEqual(again.created, []);
        assert.deepEqual(again.calls, []);
        assert.equal(store.size, 1);
    });

    it('another admin sending the same import id is refused those rows, never told or credited with the users', async () => {
        const store = new Map<string, StoredRow>();
        await setup({ store }).service.import(HR, body([person('Asha', 'Rao', {}, 2)], { importId: IMPORT_ID }));
        const other: AuthUser = { id: 8, username: 'ops', role: 'HR Admin' };
        for (const racing of [false, true]) {
            const again = setup({ store, racing });
            const result = await again.service.import(other, body([person('Uma', 'Rao', {}, 2)], { importId: IMPORT_ID }));
            assert.deepEqual(
                result.rows.map((r) => [r.outcome, r.userId, r.username, r.errors]),
                [['failed', undefined, 'uma.rao', [{ field: 'row', message: IMPORT_ID_IN_USE_MESSAGE }]]],
            );
            assert.deepEqual(again.created, []);
            assert.deepEqual(again.audits[0].changes, { entity: 'users', fileName: undefined, total: 1, created: 0, failed: 1 });
        }
        assert.equal(store.size, 1);
    });

    it('replays only rows whose user the same admin created', () => {
        assert.deepEqual(importedRowsWhere(HR, IMPORT_ID, [2, 3]), { importId: IMPORT_ID, rowNumber: { in: [2, 3] }, user: { createdBy: 'hr' } });
        assert.equal(importRowOwnedBy('hr', HR), true);
        assert.equal(importRowOwnedBy('HR ', HR), true);
        assert.equal(importRowOwnedBy('ops', HR), false);
        assert.equal(importRowOwnedBy(null, HR), false);
    });

    it('after-save steps that throw never fail the answer: one invite failing marks only its row', async () => {
        const { service, calls, audits, store } = setup({ throwIn: { invite: (u) => u === 'ravi.rao', caches: true, reconcile: true, audit: true } });
        const result = await service.import(HR, body([person('Asha', 'Rao', {}, 2), person('Ravi', 'Rao', {}, 3), person('Raj', 'Rao', {}, 4)], { importId: IMPORT_ID }));
        assert.deepEqual(
            result.rows.map((r) => [r.outcome, r.userId, r.invite]),
            [
                ['created', 101, { status: 'sent', error: null }],
                ['created', 102, { status: 'failed', error: INVITE_MESSAGES.crashed }],
                ['created', 103, { status: 'sent', error: null }],
            ],
        );
        assert.equal('created' in result && result.created, 3);
        assert.deepEqual(calls.filter((c) => c.startsWith('invite:')), ['invite:asha.rao', 'invite:ravi.rao', 'invite:raj.rao']);
        assert.equal(audits.length, 1);
        // Kept for a batch sent again.
        assert.deepEqual(store.get(`${IMPORT_ID}:3`)?.invite, { status: 'failed', error: INVITE_MESSAGES.crashed });
    });

    it('invites stop once the request has run USER_IMPORT_INVITE_BUDGET_MS; the users stay added', async () => {
        const { service, calls, store } = setup({ inviteMs: USER_IMPORT_INVITE_BUDGET_MS / 2 + 1 });
        const result = await service.import(HR, body([person('Asha', 'Rao', {}, 2), person('Ravi', 'Rao', {}, 3), person('Raj', 'Rao', {}, 4)], { importId: IMPORT_ID }));
        assert.deepEqual(
            result.rows.map((r) => [r.outcome, r.invite?.status]),
            [
                ['created', 'sent'],
                ['created', 'sent'],
                ['created', 'failed'],
            ],
        );
        assert.equal(result.rows[2].invite?.error, INVITE_MESSAGES.outOfTime);
        assert.deepEqual(calls.filter((c) => c.startsWith('invite:')), ['invite:asha.rao', 'invite:ravi.rao']);
        assert.deepEqual(store.get(`${IMPORT_ID}:4`)?.invite, { status: 'failed', error: INVITE_MESSAGES.outOfTime });
    });
});
