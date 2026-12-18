import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { secretBox } from '../../services/secretBox.js';

/**
 * A user's own Gmail for sending (CRM-615, table UserMailbox): the address and the sealed Google app password. Kept
 * apart from the service (which checks a sign-in through mail.service) so the mail layer can read it without an
 * import cycle.
 */

/** Gmail's SMTP server for every Gmail and Google Workspace mailbox (STARTTLS on 587). */
export const GMAIL_SMTP = { host: 'smtp.gmail.com', port: 587, secure: false } as const;

/** EmailLog.provider of an email sent through the sender's own Gmail (not the company sender). */
export const PERSONAL_MAIL_PROVIDER = 'user_gmail';

export const appPasswordAad = (userId: number) => `UserMailbox:${userId}:appPassword`;

/** A saved mailbox, opened for one send or check. */
export interface PersonalMailbox {
    email: string;
    password: string;
}

/** The SMTP settings that sign in to Gmail as this mailbox (nodemailer options: smtpTransportOptions in mail.service). */
export function gmailSmtpSettings(mailbox: PersonalMailbox) {
    return {
        SMTP_HOST: GMAIL_SMTP.host,
        SMTP_PORT: GMAIL_SMTP.port,
        SMTP_SECURE: GMAIL_SMTP.secure,
        SMTP_USER: mailbox.email,
        SMTP_PASS: mailbox.password,
        SMTP_EHLO_NAME: ENV.MAIL.SMTP_EHLO_NAME,
    };
}

export const userMailboxStore = {
    /** The user's saved Gmail address (no password), or null. */
    async emailOf(userId: number): Promise<string | null> {
        const row = await prisma.userMailbox.findUnique({ where: { userId }, select: { email: true } });
        return row?.email ?? null;
    },

    /**
     * The mailbox to send with, password opened. Null when none is saved or its password can't be opened (no
     * encryption key, or a key that was dropped): the email then goes out from the company sender.
     */
    async openForSending(userId: number): Promise<PersonalMailbox | null> {
        const row = await prisma.userMailbox.findUnique({ where: { userId }, select: { email: true, appPasswordEnc: true } });
        if (!row) return null;
        try {
            return { email: row.email, password: secretBox.open(row.appPasswordEnc, appPasswordAad(userId)) };
        } catch (err) {
            logger.warn({ userId, err: (err as Error).message }, "A user's Gmail app password could not be opened; sending from the company sender");
            return null;
        }
    },
};
