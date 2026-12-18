import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isSignInRefused, signInFailureMessage } from './userMailbox.service.js';
import { appPasswordAad, gmailSmtpSettings } from './userMailbox.store.js';
import { mailboxSaveSchema } from './userMailbox.validator.js';

describe('Gmail sending request (CRM-615)', () => {
    it('takes the address in lower case and the app password without its spaces', () => {
        const parsed = mailboxSaveSchema.parse({ email: '  Asha.K@Gmail.com ', appPassword: 'abcd efgh ijkl mnop' });
        assert.deepEqual(parsed, { email: 'asha.k@gmail.com', appPassword: 'abcdefghijklmnop' });
    });

    it('may leave the app password out (re-check of the saved one)', () => {
        assert.deepEqual(mailboxSaveSchema.parse({ email: 'asha.k@gmail.com' }), { email: 'asha.k@gmail.com' });
    });

    it('refuses an address that is not one, a password that is not 16 letters, and other keys', () => {
        assert.equal(mailboxSaveSchema.safeParse({ email: 'asha' , appPassword: 'abcdefghijklmnop' }).success, false);
        assert.equal(mailboxSaveSchema.safeParse({ email: 'asha.k@gmail.com', appPassword: 'my-normal-password' }).success, false);
        assert.equal(mailboxSaveSchema.safeParse({ email: 'asha.k@gmail.com', appPassword: 'abcdefghijklmno1' }).success, false);
        assert.equal(mailboxSaveSchema.safeParse({ email: 'asha.k@gmail.com', host: 'evil.example' }).success, false);
    });
});

describe('Gmail sign-in check', () => {
    it('signs in to smtp.gmail.com with STARTTLS as the mailbox', () => {
        const smtp = gmailSmtpSettings({ email: 'asha.k@gmail.com', password: 'abcdefghijklmnop' });
        assert.equal(smtp.SMTP_HOST, 'smtp.gmail.com');
        assert.equal(smtp.SMTP_PORT, 587);
        assert.equal(smtp.SMTP_SECURE, false);
        assert.equal(smtp.SMTP_USER, 'asha.k@gmail.com');
    });

    it('tells a refused sign-in apart from an unreachable server, and never repeats the password', () => {
        const refused = Object.assign(new Error('Invalid login: 535-5.7.8 Username and Password not accepted'), { responseCode: 535, code: 'EAUTH' });
        assert.equal(isSignInRefused(refused), true);
        assert.match(signInFailureMessage(refused, 'abcdefghijklmnop'), /App passwords/);

        const down = Object.assign(new Error('connect ETIMEDOUT abcdefghijklmnop'), { code: 'ETIMEDOUT' });
        assert.equal(isSignInRefused(down), false);
        const text = signInFailureMessage(down, 'abcdefghijklmnop');
        assert.match(text, /Could not reach Gmail/);
        assert.doesNotMatch(text, /abcdefghijklmnop/);
    });

    it('seals each user’s password under their own id', () => {
        assert.notEqual(appPasswordAad(1), appPasswordAad(2));
    });
});
