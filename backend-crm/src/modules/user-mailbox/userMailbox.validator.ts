import { z } from 'zod';

/** Request schemas of /api/me/mailbox (CRM-615). */

/** A Google app password is 16 letters; Google shows it in groups of four, so spaces are dropped. */
export const APP_PASSWORD_PATTERN = /^[a-z]{16}$/i;

/** PUT /api/me/mailbox. `appPassword` may be left out only to check the saved one again for the same address. */
export const mailboxSaveSchema = z.strictObject({
    email: z
        .string({ error: 'Enter your Gmail address.' })
        .trim()
        .toLowerCase()
        .min(1, 'Enter your Gmail address.')
        .max(120, 'Use at most 120 characters.')
        .pipe(z.email('Enter a valid email address.')),
    appPassword: z
        .preprocess(
            (value) => (typeof value === 'string' ? value.replace(/\s+/g, '') : value),
            z.string().regex(APP_PASSWORD_PATTERN, 'A Google app password is 16 letters (spaces are fine).'),
        )
        .optional(),
});

export type MailboxSaveInput = z.infer<typeof mailboxSaveSchema>;
