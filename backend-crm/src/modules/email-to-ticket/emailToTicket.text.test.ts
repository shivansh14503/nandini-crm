import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_ATTACHMENT_BYTES } from './emailToTicket.constants.js';
import {
    attachmentPlan,
    bodyTextOf,
    cleanSubject,
    htmlToText,
    internetIdHash,
    isMachineMail,
    latestPart,
    organizationNameFor,
    recipientsJson,
    referencedIds,
    safeAttachmentName,
    senderName,
    subjectTokens,
    withTicketNumber,
} from './emailToTicket.text.js';

/** What email to ticket reads out of a message (SVC-02): pure helpers. */

describe('email body text', () => {
    it('HTML becomes readable lines; scripts, styles and comments dropped; entities decoded', () => {
        const html =
            '<html><head><style>p{}</style></head><body><p>Hello&nbsp;team,</p><!-- x --><div>Printer &amp; scanner<br>down</div><ul><li>one</li><li>two</li></ul><script>alert(1)</script></body></html>';
        assert.equal(htmlToText(html), 'Hello team,\n\nPrinter & scanner\ndown\n\n• one\n• two');
    });

    it('keeps the new part of a reply only', () => {
        assert.equal(latestPart('Still broken.\n\nOn Mon, 7 Dec 2026 at 10:00, Support <help@acme.in> wrote:\n> Try again'), 'Still broken.');
        assert.equal(latestPart('Thanks\n-----Original Message-----\nFrom: x'), 'Thanks');
        assert.equal(latestPart('Done\n\n________________\nFrom: Support\nSent: Monday\nSubject: x'), 'Done');
        assert.equal(latestPart('Okay\n\nFrom: Support <help@acme.in>\nSent: Monday, 7 December\nTo: me'), 'Okay');
        assert.equal(latestPart('Okay\n> quoted\n> more'), 'Okay');
    });

    it('a body line starting with "From:" is not a quote unless Sent / Date follows', () => {
        assert.equal(latestPart('From: our Pune office\nthe printer is down'), 'From: our Pune office\nthe printer is down');
    });

    it('a forward with no words of its own keeps the whole text', () => {
        const text = '---------- Forwarded message ---------\nFrom: Ravi\nDate: Mon\n\nInvoice attached';
        assert.equal(latestPart(text), text);
    });

    it('text part first, else HTML, else the snippet', () => {
        assert.equal(bodyTextOf({ text: 'Plain\r\nbody', html: '<p>Html</p>' }, 'snip'), 'Plain\nbody');
        assert.equal(bodyTextOf({ text: null, html: '<p>Html</p>' }, 'snip'), 'Html');
        assert.equal(bodyTextOf({ text: '  ', html: null }, 'snip'), 'snip');
        assert.equal(bodyTextOf({ text: null, html: null }, null), '');
    });
});

describe('subjects and ticket numbers', () => {
    it('cleans the subject', () => {
        assert.equal(cleanSubject('  Printer\tdown\n '), 'Printer down');
        assert.equal(cleanSubject(''), '(no subject)');
        assert.equal(cleanSubject(null), '(no subject)');
        const long = cleanSubject('x'.repeat(400));
        assert.equal(long.length, 300);
        assert.ok(long.endsWith('…'));
    });

    it('reads bracketed tokens (at most 5, no repeats)', () => {
        assert.deepEqual(subjectTokens('Re: [TKT-0012] Printer [ #TKT-0012 ] [abc]'), ['TKT-0012', 'abc']);
        assert.deepEqual(subjectTokens('No brackets'), []);
        assert.equal(subjectTokens('[a][b][c][d][e][f][g]').length, 5);
    });

    it('puts the ticket number in front once', () => {
        assert.equal(withTicketNumber('Printer down', 'TKT-7'), '[TKT-7] Printer down');
        assert.equal(withTicketNumber('Re: [tkt-7] Printer down', 'TKT-7'), 'Re: [tkt-7] Printer down');
        assert.equal(withTicketNumber('  ', 'TKT-7'), '[TKT-7]');
    });

    it('hashes Message-IDs and lists the messages an email answers', () => {
        assert.equal(internetIdHash(null), null);
        assert.equal(internetIdHash('<a@x>'), internetIdHash('<a@x>'));
        assert.notEqual(internetIdHash('<a@x>'), internetIdHash('<b@x>'));
        assert.deepEqual(referencedIds({ 'in-reply-to': '<c@x>', references: '<a@x> <b@x> <c@x>' }), ['<c@x>', '<b@x>', '<a@x>']);
        assert.deepEqual(referencedIds({}), []);
    });
});

describe('machine mail', () => {
    it('auto-replies, bounces, lists and daemons', () => {
        assert.equal(isMachineMail({ 'auto-submitted': 'auto-replied' }, 'ravi@customer.in'), true);
        assert.equal(isMachineMail({ 'x-autoreply': 'yes' }, 'ravi@customer.in'), true);
        assert.equal(isMachineMail({ 'content-type': 'multipart/report; report-type=delivery-status' }, 'ravi@customer.in'), true);
        assert.equal(isMachineMail({}, 'MAILER-DAEMON@customer.in'), true);
        assert.equal(isMachineMail({ 'auto-submitted': 'no' }, 'ravi@customer.in'), false);
        assert.equal(isMachineMail({}, 'ravi@customer.in'), false);
    });
});

describe('who sent it', () => {
    it('display name, else the address in words', () => {
        assert.equal(senderName({ email: 'ravi@customer.in', name: 'Ravi Kumar' }), 'Ravi Kumar');
        assert.equal(senderName({ email: 'ravi.kumar+support@customer.in' }), 'ravi kumar');
        assert.equal(senderName({ email: 'ravi_k@customer.in', name: 'ravi.k@customer.in' }), 'ravi k');
        assert.equal(senderName({ email: '+++@customer.in' }), 'Customer');
    });

    it('organization: the company domain, or the person for personal mail', () => {
        assert.equal(organizationNameFor({ email: 'ravi@customer.in' }, 'Ravi'), 'CUSTOMER.IN');
        assert.equal(organizationNameFor({ email: 'ravi@gmail.com' }, 'Ravi Kumar'), 'RAVI KUMAR');
    });

    it('recipients fit the column', () => {
        const many = Array.from({ length: 40 }, (_, i) => ({ email: `person${i}@customer.in`, name: 'N'.repeat(150) }));
        const json = recipientsJson(many);
        assert.ok(json.length <= 4000);
        assert.ok(JSON.parse(json).length <= 25);
        assert.equal(recipientsJson([{ email: 'a@b.in' }]), '[{"email":"a@b.in"}]');
    });
});

describe('attachments', () => {
    it('safe names: no path, no odd characters, extension kept when cut', () => {
        assert.equal(safeAttachmentName('C:\\Users\\x\\report?.pdf'), 'report_.pdf');
        assert.equal(safeAttachmentName('../../etc/passwd'), 'passwd');
        assert.equal(safeAttachmentName('   '), 'attachment');
        const cut = safeAttachmentName(`${'a'.repeat(300)}.xlsx`);
        assert.equal(cut.length, 200);
        assert.ok(cut.endsWith('.xlsx'));
    });

    it('keeps files only: no inline pictures, programs, oversize or the 11th', () => {
        const file = (fileName: string, size = 1000, over: Partial<{ inline: boolean; file: boolean }> = {}) => ({ fileName, size, inline: false, file: true, ...over });
        const plan = attachmentPlan([
            file('logo.png', 100, { inline: true }),
            file('invite.ics', 100, { file: false }),
            file('setup.EXE'),
            file('huge.pdf', MAX_ATTACHMENT_BYTES + 1),
            ...Array.from({ length: 11 }, (_, i) => file(`photo${i}.jpg`)),
        ]);
        assert.equal(plan.length, 14);
        assert.deepEqual(
            plan.filter((d) => !d.keep).map((d) => [d.item.fileName, !d.keep && d.reason]),
            [
                ['invite.ics', 'unreadable'],
                ['setup.EXE', 'blocked_type'],
                ['huge.pdf', 'too_large'],
                ['photo10.jpg', 'too_many'],
            ],
        );
    });

    it('stops at 25 MB together', () => {
        const nine = 9 * 1024 * 1024;
        const plan = attachmentPlan([1, 2, 3].map((i) => ({ fileName: `scan${i}.pdf`, size: nine, inline: false, file: true })));
        assert.deepEqual(
            plan.map((d) => d.keep),
            [true, true, false],
        );
    });
});
