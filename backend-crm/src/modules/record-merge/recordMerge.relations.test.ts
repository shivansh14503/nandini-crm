import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    countSql,
    emailRepointSql,
    LEAD_ACTIVITY_ORGANIZATION_LABEL,
    moreDefiniteResponse,
    moveBackSql,
    patchSeriesTemplate,
    RELATIONS,
    repointSql,
    seriesBackSql,
    textBackSql,
    textLinkSql,
} from './recordMerge.relations.js';

/** DAT-02 PR 2: the relation table and its SQL (text and parameters; no live database in tests). */

const values = { mergeId: 'M1', survivorId: 'S1', loserId: 'L1', label: 'Acme', code: 'ACC-1', now: new Date('2026-12-01T00:00:00Z') };
const rel = (module: keyof typeof RELATIONS, key: string) => RELATIONS[module].find((spec) => spec.key === key)!;

describe('RELATIONS', () => {
    it('covers every link column of each module, BookingLink included', () => {
        assert.deepEqual(
            RELATIONS.organizations.map((s) => s.key),
            [
                'Contact.organizationId',
                'Organization.parentOrganizationId',
                'Opportunity.organizationId',
                'Quotation.organizationId',
                'Ticket.organizationId',
                'Contract.organizationId',
                'DevelopmentProject.organizationId',
                'Activity.organizationId',
                'Activity.relatedId',
                'Lead.convertedOrganizationId',
                'OrganizationTallySerial.organizationId',
                'BookingLink.relatedId',
            ],
        );
        assert.ok(RELATIONS.contacts.some((s) => s.key === 'ActivityAttendee.contactId' && s.dedupe === 'attendee'));
        assert.deepEqual(
            RELATIONS.leads.map((s) => s.key),
            ['Activity.relatedId', 'LoggedEmailLink.recordId', 'BookingLink.relatedId'],
        );
    });
});

describe('repointSql', () => {
    it('moves, labels and logs in one statement', () => {
        const { sql, params } = repointSql(rel('organizations', 'Opportunity.organizationId'), values);
        assert.match(sql, /^UPDATE t SET t\.\[organizationId\] = @P2, t\.\[organizationName\] = @P4, t\.\[updatedAt\] = @P5/);
        assert.match(sql, /OUTPUT @P1, N'repoint', N'Opportunity', deleted\.\[id\], N'organizationId', deleted\.\[organizationId\], inserted\.\[organizationId\], deleted\.\[organizationName\], NULL, NULL/);
        assert.match(sql, /INTO \[dbo\]\.\[RecordMergeMove\]/);
        assert.match(sql, /FROM \[dbo\]\.\[Opportunity\] t WHERE t\.\[organizationId\] = @P3$/);
        assert.deepEqual(params, ['M1', 'S1', 'L1', 'Acme', values.now]);
        assert.ok(!/isDeleted/.test(sql), 'soft-deleted children move too');
    });

    it('sets label and code of a polymorphic link and filters the module', () => {
        const { sql, params } = repointSql(rel('organizations', 'Activity.relatedId'), values, { top: 500 });
        assert.match(sql, /^UPDATE TOP \(500\) t SET/);
        assert.match(sql, /t\.\[relatedTo\] = @P4, t\.\[relatedCode\] = @P5/);
        assert.match(sql, /deleted\.\[relatedTo\], deleted\.\[relatedCode\]/);
        assert.match(sql, /t\.\[relatedModule\] = @P7/);
        assert.equal(params[6], 'organizations');
    });

    it('keeps the loser’s open follow-up when asked, and never bumps BookingLink.updatedAt', () => {
        const lead = repointSql(rel('leads', 'Activity.relatedId'), values, { keepOpenFollowUp: true }).sql;
        assert.match(lead, /NOT \(t\.\[origin\] = N'followup' AND t\.\[status\] = N'Planned' AND t\.\[isDeleted\] = 0\)/);
        assert.ok(!/origin/.test(repointSql(rel('leads', 'Activity.relatedId'), values).sql));
        assert.ok(!/updatedAt/.test(repointSql(rel('leads', 'BookingLink.relatedId'), values).sql));
    });

    it('skips colliding attendees and logged-email links, and never parents the survivor to itself', () => {
        assert.match(repointSql(rel('contacts', 'ActivityAttendee.contactId'), values).sql, /NOT EXISTS \(SELECT 1 FROM \[dbo\]\.\[ActivityAttendee\] s WHERE s\.\[activityId\] = t\.\[activityId\] AND s\.\[contactId\] = @P2\)/);
        assert.match(repointSql(rel('leads', 'LoggedEmailLink.recordId'), values).sql, /s\.\[emailId\] = t\.\[emailId\]/);
        assert.match(repointSql(rel('organizations', 'Organization.parentOrganizationId'), values).sql, /t\.\[id\] <> @P2/);
    });

    it('moves chosen email rows by id with the address in oldName', () => {
        const { sql, params } = emailRepointSql('contacts', ['e1', 'e2'], values);
        assert.match(sql, /deleted\.\[email\]/);
        assert.match(sql, /t\.\[contactId\] = @P3 AND t\.\[id\] IN \(SELECT \[value\] FROM OPENJSON\(@P4\)\)/);
        assert.equal(params[3], '["e1","e2"]');
    });
});

describe('countSql', () => {
    it('counts every relation in one query', () => {
        const { sql, params } = countSql('contacts', 'L1');
        assert.equal(sql.split('UNION ALL').length, RELATIONS.contacts.length);
        assert.equal(params[0], 'L1');
    });
});

describe('text links', () => {
    it('renames a name link and logs it', () => {
        const { sql, params } = textLinkSql(LEAD_ACTIVITY_ORGANIZATION_LABEL, { mergeId: 'M1', survivorId: 'S1', from: 'Old Co', to: 'New Co', now: values.now });
        assert.match(sql, /OUTPUT @P1, N'text', N'Activity'/);
        assert.match(sql, /t\.\[relatedId\] = @P5 AND t\.\[organizationId\] IS NULL/);
        assert.deepEqual(params, ['M1', 'New Co', 'Old Co', values.now, 'S1']);
    });
});

describe('patchSeriesTemplate', () => {
    it('points a template at the survivor and drops a duplicate attendee', () => {
        const json = JSON.stringify({
            relatedModule: 'contacts',
            relatedId: 'L1',
            contactId: 'L1',
            contact: 'Old',
            attendees: [
                { kind: 'contact', contactId: 'S1', name: 'Asha' },
                { kind: 'contact', contactId: 'L1', name: 'Old' },
                { kind: 'user', username: 'u1' },
            ],
        });
        const out = JSON.parse(patchSeriesTemplate(json, { module: 'contacts', loserId: 'L1', survivorId: 'S1', label: 'Asha' })!);
        assert.equal(out.relatedId, 'S1');
        assert.equal(out.contactId, 'S1');
        assert.equal(out.contact, 'Asha');
        assert.deepEqual(out.attendees, [
            { kind: 'contact', contactId: 'S1', name: 'Asha' },
            { kind: 'user', username: 'u1' },
        ]);
    });

    it('returns null when nothing names the loser or the JSON is broken', () => {
        assert.equal(patchSeriesTemplate(JSON.stringify({ relatedModule: 'leads', relatedId: 'X' }), { module: 'leads', loserId: 'L1', survivorId: 'S1', label: 'A' }), null);
        assert.equal(patchSeriesTemplate('{', { module: 'leads', loserId: 'L1', survivorId: 'S1', label: 'A' }), null);
        // A relatedId of another module is left alone.
        assert.equal(patchSeriesTemplate(JSON.stringify({ relatedModule: 'leads', relatedId: 'L1' }), { module: 'contacts', loserId: 'L1', survivorId: 'S1', label: 'A' }), null);
    });
});

describe('undo SQL', () => {
    it('moves logged rows back and restores a label only where it is still the merged one', () => {
        const { sql, params } = moveBackSql(rel('organizations', 'Activity.relatedId'), { mergeId: 'M1', survivorId: 'S1', mergedLabel: 'Acme', mergedCode: 'ACC-1', now: values.now });
        assert.match(sql, /SET t\.\[relatedId\] = m\.\[oldValue\], t\.\[relatedTo\] = CASE WHEN t\.\[relatedTo\] = @P3 THEN m\.\[oldName\] ELSE t\.\[relatedTo\] END/);
        assert.match(sql, /m\.\[kind\] = N'repoint' AND m\.\[tableName\] = N'Activity' AND m\.\[columnName\] = N'relatedId'/);
        assert.match(sql, /WHERE t\.\[relatedId\] = @P2 AND t\.\[relatedModule\] = @P6$/);
        assert.deepEqual(params, ['M1', 'S1', 'Acme', 'ACC-1', values.now, 'organizations']);
    });

    it('puts text and series rows back only where unchanged', () => {
        assert.match(textBackSql({ table: 'Lead', column: 'partnerCompany', updatedAt: true }, { mergeId: 'M1', now: values.now }).sql, /WHERE t\.\[partnerCompany\] = m\.\[newValue\]$/);
        assert.match(seriesBackSql({ mergeId: 'M1', now: values.now }).sql, /WHERE t\.\[templateJson\] = m\.\[newValue\]$/);
    });

    it('chunks a job undo with TOP, and runs whole without it', () => {
        const back = { mergeId: 'M1', survivorId: 'S1', mergedLabel: 'Acme', mergedCode: 'ACC-1', now: values.now };
        assert.match(moveBackSql(rel('organizations', 'Activity.relatedId'), back, { top: 500 }).sql, /^UPDATE TOP \(500\) t SET /);
        assert.match(moveBackSql(rel('organizations', 'Activity.relatedId'), back).sql, /^UPDATE t SET /);
        assert.match(textBackSql({ table: 'Lead', column: 'partnerCompany', updatedAt: true }, { mergeId: 'M1', now: values.now }, { top: 500 }).sql, /^UPDATE TOP \(500\) t SET /);
        assert.match(seriesBackSql({ mergeId: 'M1', now: values.now }, { top: 500 }).sql, /^UPDATE TOP \(500\) t SET /);
    });
});

describe('moreDefiniteResponse', () => {
    it('ranks accepted > tentative > declined > needsAction', () => {
        assert.equal(moreDefiniteResponse('accepted', 'tentative'), true);
        assert.equal(moreDefiniteResponse('declined', 'tentative'), false);
        assert.equal(moreDefiniteResponse('needsAction', 'needsAction'), false);
    });
});
