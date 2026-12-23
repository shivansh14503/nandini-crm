import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildMergeCatalog } from '../merge-fields/core/mergeFields.js';
import { MAX_RECIPIENTS } from './customerEmail.constants.js';
import { addressSourceOf, blockedRecipients, decodeFile } from './customerEmail.service.js';
import { emailableAddresses, safeFileName, textToEmailHtml, uniqueAddresses } from './customerEmail.text.js';
import { emailTemplateBodySchema, sendBodySchema } from './customerEmail.validator.js';
import { canEditTemplate, templateFieldErrors } from './customerEmailTemplate.service.js';

/** Super Admin holds every admin area whatever is stored; a role the table lacks holds none. */
const ADMIN_ROLE = 'Super Admin';
const USER_ROLE = 'Sales';

describe('an email kept on a record', () => {
    it('drops the dashboards wherever it is written: a deal somebody wrote to isn’t quiet', () => {
        const modules = fileURLToPath(new URL('..', import.meta.url));
        const writers = readdirSync(modules, { recursive: true, encoding: 'utf8' })
            .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
            .flatMap((file) => readFileSync(join(modules, file), 'utf8').split('prisma.recordEmail.create(').slice(1).map((after) => ({ file, after: after.slice(0, 1500) })));
        assert.ok(writers.length >= 2, 'somebody sends it, or a workflow rule does');
        for (const { file, after } of writers) assert.match(after, /cacheService\.invalidateAreas\('dashboard'\)/, file);
    });
});

describe('textToEmailHtml', () => {
    it('escapes the text, keeps paragraphs and line breaks and links web addresses', () => {
        const html = textToEmailHtml('Dear <Ravi>,\n\nPlease see https://crm.example.com/q/1.\nThanks\n\n\nAsha');
        assert.match(html, /Dear &lt;Ravi&gt;,<\/p>/);
        assert.match(html, /<a href="https:\/\/crm\.example\.com\/q\/1">https:\/\/crm\.example\.com\/q\/1<\/a>\.<br>Thanks/);
        assert.equal((html.match(/<p /g) ?? []).length, 3);
        assert.doesNotMatch(textToEmailHtml('<script>x</script>'), /<script>/);
    });
});

describe('recipients', () => {
    const addresses = [
        { email: 'Old@Acme.in', isPrimary: false, isOptedOut: false },
        { email: 'ravi@acme.in', isPrimary: true, isOptedOut: false },
        { email: 'no@acme.in', isPrimary: false, isOptedOut: true },
        { email: 'bounced@acme.in', isPrimary: false, isOptedOut: false, verificationStatus: 'invalid' },
    ];

    it('suggests addresses that may be emailed, the primary first', () => {
        assert.deepEqual(emailableAddresses(addresses, 'Ravi'), [
            { email: 'ravi@acme.in', name: 'Ravi', primary: true },
            { email: 'old@acme.in', name: 'Ravi', primary: false },
        ]);
        assert.deepEqual(emailableAddresses(undefined, 'x'), []);
    });

    it('reads a lead’s own addresses and an opportunity’s contact’s, and blocks opted-out ones', () => {
        assert.equal(addressSourceOf('leads', { lead: { name: 'L', emailAddress: addresses } }).name, 'L');
        const data = { opportunity: {}, contact: { name: 'Ravi', emailAddress: addresses } };
        assert.equal(addressSourceOf('opportunities', data).name, 'Ravi');
        assert.deepEqual(blockedRecipients('opportunities', data, ['ravi@acme.in', 'no@acme.in']), ['no@acme.in']);
    });

    it('reads a referral’s own addresses (CRM-666)', () => {
        const data = { referral: { name: 'Mehta', emailAddress: addresses } };
        assert.equal(addressSourceOf('referrals', data).name, 'Mehta');
        assert.deepEqual(blockedRecipients('referrals', data, ['ravi@acme.in', 'no@acme.in']), ['no@acme.in']);
    });

    it('drops repeats, compared without case', () => {
        assert.deepEqual(uniqueAddresses(['A@x.in', 'a@x.in', ' b@x.in ', '']), ['a@x.in', 'b@x.in']);
    });
});

describe('send body', () => {
    const base = { to: ['ravi@acme.in'], subject: 'Quote', body: 'Hello' };

    it('needs a recipient, a subject and a message; addresses are lower-cased', () => {
        assert.deepEqual(sendBodySchema.parse({ ...base, to: ['Ravi@Acme.in'] }).to, ['ravi@acme.in']);
        assert.equal(sendBodySchema.safeParse({ ...base, to: [] }).success, false);
        assert.equal(sendBodySchema.safeParse({ ...base, subject: ' ' }).success, false);
        assert.equal(sendBodySchema.safeParse({ ...base, body: '' }).success, false);
        assert.equal(sendBodySchema.safeParse({ ...base, to: ['not-an-address'] }).success, false);
    });

    it('has no limit on the message but caps recipients and attachments', () => {
        assert.equal(sendBodySchema.safeParse({ ...base, body: 'x'.repeat(100_000) }).success, true);
        const many = Array.from({ length: MAX_RECIPIENTS + 1 }, (_, i) => `p${i}@acme.in`);
        assert.equal(sendBodySchema.safeParse({ ...base, to: many }).success, false);
        const file = { fileName: 'a.txt', data: 'aGk=' };
        assert.equal(sendBodySchema.safeParse({ ...base, attachPdf: true, files: [file, file, file, file, file] }).success, false);
    });

    it('decodes a base64 file (data: URI allowed) and cleans its name', () => {
        const file = decodeFile({ fileName: 'C:\\docs\\price list.txt', data: 'data:text/plain;base64,aGVsbG8=' });
        assert.equal(file.content.toString(), 'hello');
        assert.equal(file.fileName, 'price list.txt');
        assert.equal(file.contentType, 'application/octet-stream');
        assert.throws(() => decodeFile({ fileName: 'x', data: '====' }), /empty/);
        assert.equal(safeFileName(`${'a'.repeat(200)}.pdf`, 150).length, 150);
        assert.ok(safeFileName(`${'a'.repeat(200)}.pdf`, 150).endsWith('.pdf'));
    });
});

describe('templates', () => {
    it('validates a template: long body, module from the list', () => {
        const ok = emailTemplateBodySchema.parse({ name: 'Follow up', module: 'leads', subject: 'Hi {{lead.name}}', body: 'x'.repeat(50_000) });
        assert.equal(ok.shared, false);
        assert.equal(emailTemplateBodySchema.safeParse({ name: 'x', module: 'products', subject: 's', body: 'b' }).success, false);
    });

    it('refuses merge fields the module does not have', () => {
        const catalog = buildMergeCatalog({ module: 'leads', fieldsByModule: { leads: [{ fieldKey: 'name', label: 'Name', fieldType: 'text', isActive: true }] }, dropdowns: [] });
        assert.deepEqual(templateFieldErrors(catalog, { subject: 'Hi {{lead.name}}', body: 'From {{sender.fullName}}' }), []);
        const errors = templateFieldErrors(catalog, { subject: 'Hi', body: 'Your {{lead.budget}}' });
        assert.deepEqual(errors[0].path, ['body']);
        assert.match(errors[0].message, /\{\{lead\.budget\}\}/);
    });

    it('lets the owner change a personal template and Channels admins change shared ones', () => {
        const asha = { username: 'asha', role: USER_ROLE };
        assert.equal(canEditTemplate(asha, { owner: 'Asha', shared: false }), true);
        assert.equal(canEditTemplate(asha, { owner: 'ravi', shared: false }), false);
        assert.equal(canEditTemplate(asha, { owner: 'asha', shared: true }), false);
        assert.equal(canEditTemplate({ username: 'boss', role: ADMIN_ROLE }, { owner: 'asha', shared: true }), true);
    });
});
