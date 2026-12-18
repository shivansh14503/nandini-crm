import nodemailer from 'nodemailer';
import { StatusCodes } from 'http-status-codes';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { auditService } from '../../services/audit.service.js';
import { smtpTransportOptions } from '../../services/mail.service.js';
import { secretBox } from '../../services/secretBox.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { maskSecret } from '../email/email.settings.js';
import { appPasswordAad, gmailSmtpSettings, GMAIL_SMTP, type PersonalMailbox } from './userMailbox.store.js';
import type { MailboxSaveInput } from './userMailbox.validator.js';

/**
 * My Profile › Gmail sending, and the optional step of new-user setup (CRM-615): the signed-in user's own Gmail
 * address and Google app password. A save signs in to smtp.gmail.com first and stores nothing when Gmail refuses; the
 * password is sealed (secretBox) and never returned. Customer emails the user sends from a record then go out from
 * this mailbox (mail.service, `MailExtras.senderUserId`).
 */

export interface UserMailboxDto {
    /** The saved Gmail address; null = not set up (or skipped). */
    email: string | null;
    lastTestAt: string | null;
    lastTestOk: boolean | null;
    lastTestMessage: string | null;
    /** The saved app password can't be opened any more (the server's encryption key changed): enter it again. */
    needsPassword: boolean;
    /** The server can keep app passwords (INTEGRATIONS_ENCRYPTION_KEY is set). */
    available: boolean;
}

const MESSAGE_MAX = 300;

/** The Gmail sign-in check, behind an object so tests can stand in for smtp.gmail.com. */
export const gmailLogin = {
    async verify(mailbox: PersonalMailbox): Promise<void> {
        const probe = nodemailer.createTransport(smtpTransportOptions(gmailSmtpSettings(mailbox)));
        try {
            await probe.verify();
        } finally {
            probe.close();
        }
    },
};

/** True when Gmail turned the address and password down (rather than not being reachable). */
export function isSignInRefused(err: unknown): boolean {
    const e = err as { responseCode?: unknown; code?: unknown };
    return e?.responseCode === 535 || e?.responseCode === 534 || e?.code === 'EAUTH';
}

/** What the user is told when the check fails: a next step for a refused sign-in, the cause otherwise. Pure. */
export function signInFailureMessage(err: unknown, password: string): string {
    if (isSignInRefused(err)) {
        return 'Gmail did not accept this address and app password. Check the address, and create a new app password at myaccount.google.com › Security › App passwords (2-Step Verification must be on). Your normal Gmail password does not work here.';
    }
    const cause = maskSecret((err as Error)?.message ?? String(err), password).replace(/\s+/g, ' ').trim();
    return `Could not reach Gmail (${GMAIL_SMTP.host}) to check it: ${cause}`.slice(0, MESSAGE_MAX);
}

const unavailable = () =>
    new HttpError('Gmail sending is not available on this server yet: it needs INTEGRATIONS_ENCRYPTION_KEY to keep app passwords safe. Ask your administrator.', StatusCodes.SERVICE_UNAVAILABLE, {
        code: 'MAILBOX_UNAVAILABLE',
    });

type Row = { email: string; appPasswordEnc: string; lastTestAt: Date | null; lastTestOk: boolean | null; lastTestMessage: string | null };

function toDto(userId: number, row: Row | null): UserMailboxDto {
    const available = secretBox.ready();
    if (!row) return { email: null, lastTestAt: null, lastTestOk: null, lastTestMessage: null, needsPassword: false, available };
    let needsPassword = false;
    try {
        secretBox.open(row.appPasswordEnc, appPasswordAad(userId));
    } catch {
        needsPassword = true;
    }
    return {
        email: row.email,
        lastTestAt: row.lastTestAt?.toISOString() ?? null,
        lastTestOk: row.lastTestOk,
        lastTestMessage: row.lastTestMessage,
        needsPassword,
        available,
    };
}

const ROW_SELECT = { email: true, appPasswordEnc: true, lastTestAt: true, lastTestOk: true, lastTestMessage: true } as const;

async function readRow(userId: number): Promise<Row | null> {
    return prisma.userMailbox.findUnique({ where: { userId }, select: ROW_SELECT });
}

function audit(user: AuthUser, from: string | null, to: string | null): void {
    if (from === to) return;
    void auditService.enqueue({ entityType: 'User', entityId: String(user.id), action: 'UPDATE', changedBy: user.username, changes: { gmailSending: { from, to } } });
}

export const userMailboxService = {
    /** GET /api/me/mailbox */
    async get(user: AuthUser): Promise<UserMailboxDto> {
        return toDto(user.id, await readRow(user.id));
    },

    /**
     * PUT /api/me/mailbox: checks the sign-in with Gmail, then saves. 400 GMAIL_SIGN_IN_FAILED (nothing saved) when
     * Gmail refuses or can't be reached; 400 when no app password is given and none is saved for this address.
     */
    async save(user: AuthUser, input: MailboxSaveInput): Promise<{ mailbox: UserMailboxDto; message: string }> {
        if (!secretBox.ready()) throw unavailable();
        const before = await readRow(user.id);
        let password = input.appPassword;
        if (!password && before && before.email === input.email) {
            try {
                password = secretBox.open(before.appPasswordEnc, appPasswordAad(user.id));
            } catch {
                password = undefined;
            }
        }
        if (!password) throw HttpError.badRequest('Enter the app password.', [{ path: ['appPassword'], message: 'Enter the 16-letter app password.' }]);
        const mailbox = { email: input.email, password };
        try {
            await gmailLogin.verify(mailbox);
        } catch (err) {
            const message = signInFailureMessage(err, password);
            logger.info({ userId: user.id, refused: isSignInRefused(err) }, 'Gmail sending: sign-in check failed, nothing saved');
            throw new HttpError(message, StatusCodes.BAD_REQUEST, {
                code: 'GMAIL_SIGN_IN_FAILED',
                errors: [{ path: [isSignInRefused(err) ? 'appPassword' : 'email'], message: isSignInRefused(err) ? 'Gmail did not accept this app password.' : 'Gmail could not be reached.' }],
            });
        }
        const now = new Date();
        const message = `Signed in to Gmail as ${mailbox.email}.`;
        const data = { email: mailbox.email, appPasswordEnc: secretBox.seal(password, appPasswordAad(user.id)), lastTestAt: now, lastTestOk: true, lastTestMessage: message };
        const row = await prisma.userMailbox.upsert({ where: { userId: user.id }, create: { userId: user.id, ...data }, update: data, select: ROW_SELECT });
        audit(user, before?.email ?? null, row.email);
        logger.info({ userId: user.id }, 'Gmail sending set up');
        return { mailbox: toDto(user.id, row), message: `Gmail connected. Emails you send from records now go out from ${row.email}.` };
    },

    /** POST /api/me/mailbox/test: signs in with the saved address and password again and records the result. */
    async test(user: AuthUser): Promise<{ ok: boolean; message: string; mailbox: UserMailboxDto }> {
        const row = await readRow(user.id);
        if (!row) throw HttpError.notFound('Gmail sending is not set up.');
        let ok = false;
        let message = 'The saved app password can no longer be read on this server. Enter it again.';
        let password: string | null = null;
        try {
            password = secretBox.open(row.appPasswordEnc, appPasswordAad(user.id));
        } catch {
            password = null;
        }
        if (password !== null) {
            try {
                await gmailLogin.verify({ email: row.email, password });
                ok = true;
                message = `Signed in to Gmail as ${row.email}.`;
            } catch (err) {
                message = signInFailureMessage(err, password);
            }
        }
        const updated = await prisma.userMailbox.update({
            where: { userId: user.id },
            data: { lastTestAt: new Date(), lastTestOk: ok, lastTestMessage: message.slice(0, MESSAGE_MAX) },
            select: ROW_SELECT,
        });
        return { ok, message, mailbox: toDto(user.id, updated) };
    },

    /** DELETE /api/me/mailbox: emails go out from the company sender again. */
    async remove(user: AuthUser): Promise<UserMailboxDto> {
        const before = await readRow(user.id);
        if (before) {
            await prisma.userMailbox.deleteMany({ where: { userId: user.id } });
            audit(user, before.email, null);
        }
        return toDto(user.id, null);
    },
};
