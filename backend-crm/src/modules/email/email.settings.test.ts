import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/httpError.js';
import {
    changedTransportFields,
    firstSaveDefaults,
    MAIL_OFF_REASONS,
    maskSecret,
    outboundSettingsPatchSchema,
    parseFromHeader,
    readinessOf,
    saveOutboundSettings,
    smtpSettingsOf,
    smtpSourceOf,
    type MailConfig,
    type OutboundSettings,
} from './email.settings.js';

const settings = (over: Partial<OutboundSettings> = {}): OutboundSettings => ({
    provider: 'gmail',
    enabled: true,
    senderEmail: 'crm@nandiniinfosys.com',
    senderName: 'Nandini CRM',
    replyTo: null,
    dailyLimit: 1500,
    smtpHost: null,
    smtpPort: 587,
    smtpSecure: false,
    smtpUser: null,
    smtpPassEnc: null,
    lastTestAt: null,
    lastTestOk: null,
    lastTestMessage: null,
    updatedBy: null,
    updatedAt: null,
    saved: true,
    ...over,
});
const key: { configured: boolean; clientEmail: string | null; clientId: string | null } = { configured: true, clientEmail: 'crm@proj.iam.gserviceaccount.com', clientId: '1234' };
const smtpOff = { ENABLED: false, SMTP_HOST: undefined, FROM: 'Nandini CRM <crm@nandiniinfosys.com>' };
const smtpOn = { ENABLED: true, SMTP_HOST: 'smtp-relay.gmail.com', FROM: 'Nandini CRM <crm@nandiniinfosys.com>' };
const config = (s: OutboundSettings, googleKey = key): MailConfig => ({ settings: s, googleKey });

describe('readinessOf', () => {
    it('sends with Gmail when switched on, with a sender, the Google key and the encryption key', () => {
        assert.deepEqual(readinessOf(config(settings()), smtpOff, true), { ready: true, provider: 'gmail', fromEmail: 'crm@nandiniinfosys.com', fromName: 'Nandini CRM' });
    });

    it('says why Gmail cannot send', () => {
        const reason = (c: MailConfig, enc = true) => {
            const r = readinessOf(c, smtpOff, enc);
            return r.ready ? null : r.reason;
        };
        assert.equal(reason(config(settings({ enabled: false }))), MAIL_OFF_REASONS.switchedOff);
        assert.equal(reason(config(settings({ senderEmail: null }))), MAIL_OFF_REASONS.noSender);
        assert.equal(reason(config(settings()), false), MAIL_OFF_REASONS.noEncryptionKey);
        assert.equal(reason(config(settings(), { configured: false, clientEmail: null, clientId: null })), MAIL_OFF_REASONS.noGoogleKey);
    });

    it('keeps the SMTP environment settings working while no settings are saved', () => {
        const legacy = settings({ provider: 'smtp', saved: false, senderEmail: null, senderName: null });
        assert.deepEqual(readinessOf(config(legacy), smtpOn, false), { ready: true, provider: 'smtp', fromEmail: 'crm@nandiniinfosys.com', fromName: 'Nandini CRM' });
        assert.equal(readinessOf(config(legacy), smtpOff, false).ready, false);
        assert.equal(readinessOf(config(settings({ provider: 'smtp', enabled: false })), smtpOn, false).ready, false);
    });

    it('has no built-in sender: server SMTP without MAIL_FROM sends as SMTP_USER, else is off (CRM-484)', () => {
        const legacy = settings({ provider: 'smtp', saved: false, senderEmail: null, senderName: null });
        const noFrom = { ENABLED: true, SMTP_HOST: 'smtp-relay.gmail.com', FROM: undefined };
        assert.deepEqual(readinessOf(config(legacy), { ...noFrom, SMTP_USER: 'Crm@X.com' }, false), { ready: true, provider: 'smtp', fromEmail: 'crm@x.com', fromName: null });
        assert.deepEqual(readinessOf(config(legacy), noFrom, false), { ready: false, provider: 'smtp', reason: MAIL_OFF_REASONS.noSenderSmtp });
        assert.deepEqual(readinessOf(config(legacy), { ...noFrom, SMTP_USER: 'apikey' }, false), { ready: false, provider: 'smtp', reason: MAIL_OFF_REASONS.noSenderSmtp });
        assert.deepEqual(readinessOf(config({ ...legacy, senderEmail: 'sales@x.com', senderName: 'Sales' }), noFrom, false), { ready: true, provider: 'smtp', fromEmail: 'sales@x.com', fromName: 'Sales' });
    });
});

describe('outbound settings', () => {
    it('parses a From header', () => {
        assert.deepEqual(parseFromHeader('Nandini CRM <crm@x.com>'), { name: 'Nandini CRM', email: 'crm@x.com' });
        assert.deepEqual(parseFromHeader('crm@x.com'), { name: null, email: 'crm@x.com' });
    });

    it('validates a patch: emails, a header-safe display name and the Google daily cap', () => {
        assert.deepEqual(outboundSettingsPatchSchema.parse({ senderEmail: ' CRM@Nandiniinfosys.com ', senderName: 'Nandini\r\n<CRM>' }), {
            senderEmail: 'crm@nandiniinfosys.com',
            senderName: 'Nandini CRM',
        });
        assert.equal(outboundSettingsPatchSchema.parse({ replyTo: '' }).replyTo, null);
        assert.equal(outboundSettingsPatchSchema.safeParse({ senderEmail: 'nope' }).success, false);
        assert.equal(outboundSettingsPatchSchema.safeParse({ dailyLimit: 2001 }).success, false);
        assert.equal(outboundSettingsPatchSchema.safeParse({}).success, false);
        assert.equal(outboundSettingsPatchSchema.safeParse({ password: 'x' }).success, false);
    });
});

describe('firstSaveDefaults', () => {
    it('starts on SMTP, switched on, while the server SMTP settings are on, so a first check never turns mail off', () => {
        assert.deepEqual(firstSaveDefaults(true), { provider: 'smtp', enabled: true });
        const row = settings({ ...firstSaveDefaults(true), saved: true, senderEmail: null, senderName: null });
        assert.equal(readinessOf(config(row), { ENABLED: true, SMTP_HOST: 'smtp.gmail.com', FROM: 'Nandini CRM <crm@nandiniinfosys.com>' }, false).ready, true);
    });
    it('starts on the Gmail API, switched off, when SMTP is off on the server', () => {
        assert.deepEqual(firstSaveDefaults(false), { provider: 'gmail', enabled: false });
    });
});

describe('SMTP entered on the page (CRM-149)', () => {
    const env = { ENABLED: true, SMTP_HOST: 'smtp-relay.gmail.com', SMTP_PORT: 587, SMTP_SECURE: false, SMTP_USER: 'env@x.com', SMTP_PASS: 'env-pass', SMTP_EHLO_NAME: 'crm.example.com', FROM: 'Nandini CRM <crm@nandiniinfosys.com>' };
    const envOff = { ...env, ENABLED: false, SMTP_HOST: undefined };
    const page = (over: Partial<OutboundSettings> = {}) =>
        settings({ provider: 'smtp', senderEmail: null, senderName: null, smtpHost: 'smtp.office365.com', smtpPort: 587, smtpSecure: false, smtpUser: 'crm@nandiniinfosys.com', ...over });

    it('uses the page server when a host is saved, else the server settings, else nothing', () => {
        assert.equal(smtpSourceOf(page(), envOff), 'page');
        assert.equal(smtpSourceOf(page({ smtpHost: null }), env), 'server');
        assert.equal(smtpSourceOf(page({ smtpHost: null }), envOff), null);
        assert.deepEqual(smtpSettingsOf(page({ smtpHost: null }), env), {
            SMTP_HOST: 'smtp-relay.gmail.com',
            SMTP_PORT: 587,
            SMTP_SECURE: false,
            SMTP_USER: 'env@x.com',
            SMTP_PASS: 'env-pass',
            SMTP_EHLO_NAME: 'crm.example.com',
        });
        assert.deepEqual(smtpSettingsOf(page({ smtpSecure: true, smtpPort: 465 }), env), {
            SMTP_HOST: 'smtp.office365.com',
            SMTP_PORT: 465,
            SMTP_SECURE: true,
            SMTP_USER: 'crm@nandiniinfosys.com',
            SMTP_PASS: undefined,
            SMTP_EHLO_NAME: 'crm.example.com',
        });
        assert.equal(smtpSettingsOf(page({ smtpHost: null }), envOff), null);
    });

    it('is ready without MAIL_ENABLED and sends as the username when no sender address is set', () => {
        assert.deepEqual(readinessOf(config(page()), envOff, false), { ready: true, provider: 'smtp', fromEmail: 'crm@nandiniinfosys.com', fromName: null });
        assert.deepEqual(readinessOf(config(page({ senderEmail: 'sales@nandiniinfosys.com', senderName: 'Sales' })), envOff, false), {
            ready: true,
            provider: 'smtp',
            fromEmail: 'sales@nandiniinfosys.com',
            fromName: 'Sales',
        });
        // A username that isn't an address: the MAIL_FROM fallback.
        assert.deepEqual(readinessOf(config(page({ smtpUser: 'apikey' })), envOff, false), { ready: true, provider: 'smtp', fromEmail: 'crm@nandiniinfosys.com', fromName: 'Nandini CRM' });
        // …and without MAIL_FROM there is no made-up sender: mail is off until an address is set (CRM-484).
        assert.deepEqual(readinessOf(config(page({ smtpUser: 'apikey' })), { ...envOff, FROM: undefined }, false), { ready: false, provider: 'smtp', reason: MAIL_OFF_REASONS.noSenderSmtp });
    });

    it('is not ready when switched off, or when a saved password cannot be opened', () => {
        const reason = (s: OutboundSettings, enc: boolean) => {
            const r = readinessOf(config(s), envOff, enc);
            return r.ready ? null : r.reason;
        };
        assert.equal(reason(page({ enabled: false }), true), MAIL_OFF_REASONS.switchedOff);
        assert.equal(reason(page({ smtpPassEnc: 'enc:v1:k1:a:b:c' }), false), MAIL_OFF_REASONS.noEncryptionKeySmtp);
        assert.equal(reason(page({ smtpPassEnc: 'enc:v1:k1:a:b:c' }), true), null);
        assert.equal(reason(page({ smtpHost: null }), true), MAIL_OFF_REASONS.smtpOff);
    });

    it('validates the SMTP fields; an empty password means keep, null means remove', () => {
        assert.deepEqual(outboundSettingsPatchSchema.parse({ smtpHost: ' SMTP.Office365.com ', smtpPort: '587', smtpSecure: false, smtpUser: ' crm@x.com ', smtpPassword: '' }), {
            smtpHost: 'smtp.office365.com',
            smtpPort: 587,
            smtpSecure: false,
            smtpUser: 'crm@x.com',
            smtpPassword: '',
        });
        assert.equal(outboundSettingsPatchSchema.parse({ smtpHost: '' }).smtpHost, null);
        assert.equal(outboundSettingsPatchSchema.parse({ smtpPassword: null }).smtpPassword, null);
        assert.equal(outboundSettingsPatchSchema.safeParse({ smtpHost: 'smtp.x.com/evil' }).success, false);
        assert.equal(outboundSettingsPatchSchema.safeParse({ smtpHost: 'https://smtp.x.com' }).success, false);
        assert.equal(outboundSettingsPatchSchema.safeParse({ smtpPort: 0 }).success, false);
        assert.equal(outboundSettingsPatchSchema.safeParse({ smtpPort: 70000 }).success, false);
        assert.equal(outboundSettingsPatchSchema.safeParse({ smtpUser: 'a\r\nb' }).success, false);
        assert.equal(outboundSettingsPatchSchema.safeParse({ smtpPassword: 'a\nb' }).success, false);
    });

    it('masks the password inside an error text', () => {
        assert.equal(maskSecret('535 bad login s3cret-pass for crm', 's3cret-pass'), '535 bad login •••• for crm');
        assert.equal(maskSecret('535 bad login', undefined), '535 bad login');
    });
});

describe('changedTransportFields (SEC-10: transport changes are full admin only)', () => {
    it('reports nothing for a save that keeps the provider, sender and SMTP server', () => {
        const before = settings({ provider: 'smtp', smtpHost: 'smtp.example.com', smtpUser: 'crm', smtpPassEnc: 'sealed' });
        assert.deepEqual(changedTransportFields({ provider: 'smtp', senderEmail: 'crm@nandiniinfosys.com', senderName: 'CRM', dailyLimit: 200, enabled: false }, before), []);
    });

    it('reports each changed transport field', () => {
        const changed = changedTransportFields(
            { provider: 'smtp', senderEmail: 'sales@nandiniinfosys.com', replyTo: 'x@evil.test', smtpHost: 'smtp.evil.test', smtpPort: 465, smtpSecure: true, smtpUser: 'x' },
            settings(),
        );
        assert.deepEqual(changed, ['provider', 'senderEmail', 'replyTo', 'smtpHost', 'smtpPort', 'smtpSecure', 'smtpUser']);
    });

    it('reports a new or removed password, not a cleared one that was never set', () => {
        assert.deepEqual(changedTransportFields({ smtpPassEnc: 'sealed' }, settings()), ['smtpPassword']);
        assert.deepEqual(changedTransportFields({ smtpPassEnc: null }, settings({ smtpPassEnc: 'sealed' })), ['smtpPassword']);
        assert.deepEqual(changedTransportFields({ smtpPassEnc: null }, settings()), []);
    });
});

describe('saveOutboundSettings for an admin who may not change the transport (SEC-10)', () => {
    const real = (prisma as unknown as Record<string, unknown>).outboundEmailSetting;
    afterEach(() => Object.defineProperty(prisma, 'outboundEmailSetting', { value: real, configurable: true, writable: true }));
    const row = (over: Record<string, unknown> = {}) => ({ id: 1, ...settings({ provider: 'smtp', senderName: 'CRM', smtpHost: null, smtpUser: 'relay@corp.com', smtpPassEnc: 'sealed', ...over }) });
    const fake = (stored: Record<string, unknown>) => {
        const writes: unknown[] = [];
        Object.defineProperty(prisma, 'outboundEmailSetting', {
            value: {
                findUnique: async () => stored,
                upsert: async (args: { update: Record<string, unknown> }) => {
                    writes.push(args.update);
                    return { ...stored, ...args.update };
                },
            },
            configurable: true,
            writable: true,
        });
        return writes;
    };

    it('saves the display name when the page repeats an empty host over a login saved without one', async () => {
        const writes = fake(row());
        const page = outboundSettingsPatchSchema.parse({ provider: 'smtp', enabled: true, senderEmail: 'crm@nandiniinfosys.com', senderName: 'Nandini', replyTo: null, dailyLimit: 1500, smtpHost: null });
        const { after } = await saveOutboundSettings(page, 'chan', { mayChangeTransport: false });
        assert.equal(after.senderName, 'Nandini');
        assert.equal(after.smtpUser, 'relay@corp.com');
        assert.equal(writes.length, 1);
    });

    it('refuses a new reply-to or SMTP host with 403 ADMIN_AREA_NOT_HELD on each field, writing nothing', async () => {
        const writes = fake(row());
        await assert.rejects(saveOutboundSettings(outboundSettingsPatchSchema.parse({ replyTo: 'x@evil.test', smtpHost: 'smtp.evil.test' }), 'chan', { mayChangeTransport: false }), (err: unknown) => {
            assert.ok(err instanceof HttpError);
            assert.equal(err.statusCode, 403);
            assert.equal(err.code, 'ADMIN_AREA_NOT_HELD');
            assert.deepEqual(err.errors?.map((e) => e.path?.[0]), ['replyTo', 'smtpHost']);
            return true;
        });
        assert.equal(writes.length, 0);
    });

    it('a full admin clearing the host still drops the login', async () => {
        const writes = fake(row({ smtpHost: 'smtp.corp.com' }));
        await saveOutboundSettings(outboundSettingsPatchSchema.parse({ smtpHost: null }), 'admin');
        assert.deepEqual(writes[0], { smtpHost: null, smtpUser: null, smtpPassEnc: null, lastTestAt: null, lastTestOk: null, lastTestMessage: null, updatedBy: 'admin' });
    });
});
