import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    categoryFor,
    changedFieldsOf,
    labelFromChanges,
    moduleFor,
    moduleTitle,
    redact,
    REDACTED,
    severityFor,
} from './auditCatalog.js';

describe('moduleFor', () => {
    it('maps records to their CRM module and admin rows to their admin area', () => {
        assert.equal(moduleFor('Lead'), 'leads');
        assert.equal(moduleFor('Contract'), 'contracts');
        assert.equal(moduleFor('CompanyFormats'), 'company-formats');
        assert.equal(moduleFor('Activity'), 'activities');
        assert.equal(moduleFor('DropdownOption'), 'form-customization');
        assert.equal(moduleFor('PdfAsset'), 'pdf-templates');
        assert.equal(moduleFor('Scorecard'), 'list-scorecards');
        assert.equal(moduleFor('User'), 'users');
        assert.equal(moduleFor('Setting'), 'admin-settings');
    });
    it('files an import under the module it filled', () => {
        assert.equal(moduleFor('Import', { entity: 'contacts', total: 4 }), 'contacts');
        assert.equal(moduleFor('Import', {}), 'imports');
    });
    it('files an import undo (DAT-04) under the module it emptied, as a DATA notice labelled by the file', () => {
        const changes = { entity: 'leads', fileName: 'leads.xlsx', outcome: 'undone', deleted: 118, reverted: 0, partial: 0, kept: 0, already: 0, failed: 0 };
        assert.equal(moduleFor('Import', changes), 'leads');
        assert.equal(categoryFor('Import', 'IMPORT_UNDO'), 'DATA');
        assert.equal(severityFor('IMPORT_UNDO', 'DATA'), 'NOTICE');
        assert.equal(changedFieldsOf('IMPORT_UNDO', changes), null);
        assert.equal(labelFromChanges('Import', 'imp-1', changes), 'leads.xlsx');
    });
    it('files a mass update (DAT-03) under the module it changed, as a DATA notice labelled by its summary', () => {
        const changes = { entity: 'contacts', action: 'transfer', summary: 'Change Assigned To to Ravi on 3 contacts', succeeded: 3 };
        assert.equal(moduleFor('MassAction', changes), 'contacts');
        assert.equal(moduleFor('MassAction', {}), 'mass-update');
        assert.equal(categoryFor('MassAction', 'MASS_ACTION'), 'DATA');
        assert.equal(severityFor('MASS_ACTION', 'DATA'), 'NOTICE');
        assert.equal(changedFieldsOf('MASS_ACTION', changes), null);
        assert.equal(labelFromChanges('MassAction', 'run-1', changes), 'Change Assigned To to Ravi on 3 contacts');
    });
});

describe('security alerts and list exports (SEC-12)', () => {
    it('a list export is a SECURITY notice filed under the module it exported', () => {
        const changes = { module: 'form-customization', rows: 12, total: 12, truncated: false, selection: 'view' };
        assert.equal(moduleFor('ListExport', changes), 'form-customization');
        assert.equal(categoryFor('ListExport', 'EXPORT'), 'SECURITY');
        assert.equal(severityFor('EXPORT', 'SECURITY'), 'NOTICE');
        assert.equal(labelFromChanges('ListExport', 'form-customization', changes), 'Form Customization list export');
    });
    it('a page printed from the browser is filed under the module it was of (CRM-731)', () => {
        assert.equal(moduleFor('PagePrint', { module: 'leads' }), 'leads');
        assert.equal(moduleFor('PagePrint'), 'pulse');
        assert.equal(categoryFor('PagePrint', 'PRINT'), 'SECURITY');
        assert.equal(severityFor('PRINT', 'SECURITY'), 'INFO');
    });
    it('an alert raised is a SECURITY warning on the Audit Log; acknowledging and resolving it are notices', () => {
        assert.equal(moduleFor('SecurityAlert'), 'audit-log');
        for (const action of ['SECURITY_ALERT', 'SECURITY_ALERT_ACK', 'SECURITY_ALERT_RESOLVE'] as const) assert.equal(categoryFor('SecurityAlert', action), 'SECURITY');
        assert.equal(severityFor('SECURITY_ALERT', 'SECURITY'), 'WARNING');
        assert.equal(severityFor('SECURITY_ALERT_ACK', 'SECURITY'), 'NOTICE');
        assert.equal(severityFor('SECURITY_ALERT_RESOLVE', 'SECURITY'), 'NOTICE');
        assert.equal(labelFromChanges('SecurityAlert', '4', { rule: 'mass_deletes', title: '72 records deleted by asha in 10 minutes' }), '72 records deleted by asha in 10 minutes');
    });
    it('storage / backup warnings and restore drills are Configuration entries of System Health', () => {
        assert.equal(moduleFor('SystemHealthWarning'), 'system-health');
        assert.equal(moduleFor('RestoreDrill'), 'system-health');
        assert.equal(moduleFor('SystemMaintenance'), 'system-health');
        assert.equal(categoryFor('SystemMaintenance', 'UPDATE'), 'CONFIG');
        assert.equal(labelFromChanges('SystemMaintenance', 'clear-caches', { _meta: { label: 'Clear caches' } }), 'Clear caches');
        assert.equal(categoryFor('SystemHealthWarning', 'CREATE'), 'CONFIG');
        assert.equal(categoryFor('RestoreDrill', 'CREATE'), 'CONFIG');
        assert.equal(labelFromChanges('SystemHealthWarning', '3', { kind: 'storage', title: 'Database is 72% full (7.2 GB of 10 GB)' }), 'Database is 72% full (7.2 GB of 10 GB)');
        assert.equal(labelFromChanges('RestoreDrill', '1', { performedOn: '2026-12-02', result: 'passed' }), 'Restore drill 2026-12-02 (passed)');
    });
});

describe('categoryFor / severityFor', () => {
    it('sign-ins and refused access are SECURITY whatever the entity', () => {
        assert.equal(categoryFor('User', 'LOGIN'), 'SECURITY');
        assert.equal(categoryFor('User', 'ACCESS_DENIED'), 'SECURITY');
    });
    it('admin settings are CONFIG, records are DATA', () => {
        assert.equal(categoryFor('FormField', 'UPDATE'), 'CONFIG');
        assert.equal(categoryFor('Scorecard', 'DELETE'), 'CONFIG');
        assert.equal(categoryFor('DrawerLayout', 'UPDATE'), 'CONFIG');
        assert.equal(categoryFor('CompanyFormats', 'UPDATE'), 'CONFIG');
        assert.equal(categoryFor('Setting', 'DELETE'), 'CONFIG');
        assert.equal(categoryFor('Quotation', 'UPDATE'), 'DATA');
    });
    it('grades severity', () => {
        assert.equal(severityFor('UPDATE', 'DATA'), 'INFO');
        assert.equal(severityFor('DELETE', 'DATA'), 'NOTICE');
        assert.equal(severityFor('REVERT', 'DATA'), 'NOTICE');
        assert.equal(severityFor('UPDATE', 'CONFIG'), 'NOTICE');
        assert.equal(severityFor('LOGIN_FAILED', 'SECURITY'), 'WARNING');
        assert.equal(severityFor('ACCESS_DENIED', 'SECURITY'), 'WARNING');
        assert.equal(severityFor('LOGIN', 'SECURITY'), 'INFO');
    });
    it('password changes and sessions signed out from My Profile are SECURITY notices', () => {
        assert.equal(categoryFor('User', 'PASSWORD_CHANGE'), 'SECURITY');
        assert.equal(categoryFor('User', 'SESSION_REVOKE'), 'SECURITY');
        assert.equal(severityFor('PASSWORD_CHANGE', 'SECURITY'), 'NOTICE');
        assert.equal(severityFor('SESSION_REVOKE', 'SECURITY'), 'NOTICE');
        assert.equal(changedFieldsOf('PASSWORD_CHANGE', { passwordChangedAt: { from: null, to: '2026-11-26T10:00:00.000Z' } }), null);
    });
    it('an admin password reset (Admin › Users) is a SECURITY notice with no changed fields', () => {
        assert.equal(categoryFor('User', 'PASSWORD_RESET'), 'SECURITY');
        assert.equal(severityFor('PASSWORD_RESET', 'SECURITY'), 'NOTICE');
        assert.equal(changedFieldsOf('PASSWORD_RESET', { passwordChangeRequired: true, generated: true }), null);
    });
    it('a profile edit is a DATA update of the user', () => {
        assert.equal(categoryFor('User', 'UPDATE'), 'DATA');
        assert.equal(changedFieldsOf('UPDATE', { firstName: { from: 'A', to: 'B' }, photo: { from: null, to: 'p1' } }), '|firstName|photo|');
    });
});

describe('RSVP entries', () => {
    it('are a DATA diff of the attendees, like an update', () => {
        assert.equal(categoryFor('Activity', 'RSVP'), 'DATA');
        assert.equal(severityFor('RSVP', 'DATA'), 'INFO');
        assert.equal(changedFieldsOf('RSVP', { attendees: { from: [], to: [{ kind: 'user' }] } }), '|attendees|');
    });
});

describe('changedFieldsOf', () => {
    it('lists the diffed fields of an update, skipping entry metadata', () => {
        const changes = {
            status: { from: 'New', to: 'Qualified' },
            assignedTo: { from: 'a', to: 'b' },
            _meta: { module: 'leads', actorRole: 'Admin' },
            followUp: { from: 'x', to: 'y' },
            reason: 'note',
        };
        assert.equal(changedFieldsOf('UPDATE', changes), '|status|assignedTo|');
    });
    it('counts a value that was added or removed (JSON drops the undefined side)', () => {
        const changes = JSON.parse(JSON.stringify({ companyPrefix: { from: '', to: 'NIPL' }, lead: { from: undefined, to: { modulePrefix: 'L' } } }));
        assert.equal(changedFieldsOf('UPDATE', changes), '|companyPrefix|lead|');
        assert.equal(changedFieldsOf('UPDATE', { removed: { from: 'x' } }), '|removed|');
        assert.equal(changedFieldsOf('UPDATE', { note: { to: 1, by: 'x' } }), null);
    });
    it('is null for snapshots, non-diff actions and empty diffs', () => {
        assert.equal(changedFieldsOf('CREATE', { name: 'Acme' }), null);
        assert.equal(changedFieldsOf('UPDATE', { reordered: 32 }), null);
        assert.equal(changedFieldsOf('UPDATE', null), null);
    });
    it('stays within 1,000 characters', () => {
        const changes = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`field${i}`, { from: 1, to: 2 }]));
        const fields = changedFieldsOf('UPDATE', changes)!;
        assert.ok(fields.length <= 1000);
        assert.ok(fields.startsWith('|field0|') && fields.endsWith('|'));
    });
});

describe('redact', () => {
    it('replaces sensitive keys at any depth, diffs included, without touching the input', () => {
        const input = { username: 'a', password: 'p', nested: { apiKey: 'k', passwordHash: { from: 'x', to: 'y' } }, list: [{ token: 't' }] };
        const out = redact(input);
        assert.deepEqual(out, { username: 'a', password: REDACTED, nested: { apiKey: REDACTED, passwordHash: REDACTED }, list: [{ token: REDACTED }] });
        assert.equal(input.password, 'p');
    });
    it('redacts every password field of a change-password form, but not passwordChangedAt', () => {
        const out = redact({ currentPassword: 'a', newPassword: 'b', confirmPassword: 'c', passwordChangedAt: { from: null, to: 't' } });
        assert.deepEqual(out, { currentPassword: REDACTED, newPassword: REDACTED, confirmPassword: REDACTED, passwordChangedAt: { from: null, to: 't' } });
    });
    it('passes primitives through', () => {
        assert.equal(redact('x'), 'x');
        assert.equal(redact(null), null);
    });
    it('hides integration secrets and OAuth tokens (exact keys, snake_case, and the camelCase suffix rule)', () => {
        const keys = [
            'secrets',
            'secretsEnc',
            'syncCursor',
            'clientSecret',
            'webhookSecret',
            'idToken',
            'codeVerifier',
            'access_token',
            'refresh_token',
            'id_token',
            'client_secret',
            'code_verifier',
            'accessTokenEnc',
            'refreshTokenEnc',
            'zoomWebhookSecret',
            'smtpPassword',
            'channelToken',
        ];
        const out = redact(Object.fromEntries(keys.map((key) => [key, 'value']))) as Record<string, unknown>;
        for (const key of keys) assert.equal(out[key], REDACTED, key);
    });
    it('keeps record codes, custom fields that merely contain "otp" / "token", and the non-secret integration fields', () => {
        const input = {
            code: 'LD-0012',
            leadCode: 'LD-0012',
            hotProspect: 'Yes',
            tokenVersion: 3,
            tokens: 4,
            secretChanged: true,
            secretCleared: true,
            clientSecretExpiresOn: '2027-01-31',
            clientId: 'abc.apps.googleusercontent.com',
            enabled: { from: false, to: true },
        };
        assert.deepEqual(redact(input), input);
    });
});

describe('integration audit entities', () => {
    it('files provider set-ups under Integrations as CONFIG, connections under the calendar', () => {
        assert.equal(moduleFor('IntegrationProvider'), 'admin-integrations');
        assert.equal(categoryFor('IntegrationProvider', 'UPDATE'), 'CONFIG');
        assert.equal(severityFor('UPDATE', categoryFor('IntegrationProvider', 'UPDATE')), 'NOTICE');
        assert.equal(moduleFor('CalendarConnection'), 'calendar');
        assert.equal(labelFromChanges('IntegrationProvider', 'microsoft', {}), 'Microsoft 365');
        assert.equal(labelFromChanges('CalendarConnection', 'c1', { accountEmail: 'asha@nandiniinfosys.com' }), 'asha@nandiniinfosys.com');
    });
    it('treats CONNECT / DISCONNECT as SECURITY notices that are not diffs', () => {
        assert.equal(categoryFor('CalendarConnection', 'CONNECT'), 'SECURITY');
        assert.equal(categoryFor('CalendarConnection', 'DISCONNECT'), 'SECURITY');
        assert.equal(severityFor('CONNECT', 'SECURITY'), 'NOTICE');
        assert.equal(severityFor('DISCONNECT', 'SECURITY'), 'NOTICE');
        assert.equal(categoryFor('IntegrationProvider', 'TEST_AS_USER'), 'SECURITY');
        assert.equal(severityFor('TEST_AS_USER', 'SECURITY'), 'NOTICE');
        assert.equal(changedFieldsOf('CONNECT', { provider: { from: null, to: 'google' } }), null);
    });
});

describe('moduleTitle', () => {
    it('formats module keys', () => {
        assert.equal(moduleTitle('form-customization'), 'Form Customization');
        assert.equal(moduleTitle('leads'), 'Leads');
        assert.equal(moduleTitle('shared'), 'Shared');
        assert.equal(moduleTitle(undefined), undefined);
    });
});

describe('labelFromChanges', () => {
    it('reads the record snapshot, or the new value of a renamed field', () => {
        assert.equal(labelFromChanges('Organization', 'id', { organizationName: 'ACME PVT LTD' }), 'ACME PVT LTD');
        assert.equal(labelFromChanges('City', '7', { cityName: { from: 'Old', to: 'New' } }), 'New');
        assert.equal(labelFromChanges('Ticket', 'id', { organizationName: 'Org' }), 'Org');
        assert.equal(labelFromChanges('Contract', 'id', { contractTitle: 'Tally TSS', organizationName: 'Org' }), 'Tally TSS');
        assert.equal(labelFromChanges('Contract', 'id', { organizationName: 'Org' }), 'Org');
        assert.equal(labelFromChanges('Activity', 'id', { subject: 'Kick-off call', organizationName: 'Org' }), 'Kick-off call');
        assert.equal(labelFromChanges('Activity', 'id', { subject: { from: 'Call', to: 'Demo' } }), 'Demo');
    });
    it('names form-customization entries by module and field, or the whole form', () => {
        assert.equal(labelFromChanges('FormField', 'f1', { _meta: { module: 'leads', fieldLabel: 'Phone 3' } }), 'Leads › Phone 3');
        assert.equal(labelFromChanges('FormField', 'leads', { reordered: 32, _meta: { module: 'leads' } }), 'Leads form');
        assert.equal(labelFromChanges('FormField', 'organizations', { reset: true }), 'Organizations form');
        assert.equal(labelFromChanges('DropdownOption', 'o1', { _meta: { categoryLabel: 'Lead Status', optionLabel: 'Won' } }), 'Lead Status › Won');
    });
    it('names settings rows', () => {
        assert.equal(labelFromChanges('Scorecard', 'opportunities', {}), 'Opportunities scorecard');
        assert.equal(labelFromChanges('DrawerLayout', 'leads', {}), 'Leads drawer layout');
        assert.equal(labelFromChanges('DrawerPiece', 'p1', { name: 'Follow-up card' }), 'Drawer pieces › Follow-up card');
        assert.equal(labelFromChanges('DocumentSeries', 'document-series', {}), 'Document Series');
        assert.equal(labelFromChanges('CompanyFormats', 'company-formats', {}), 'Company Formats');
        assert.equal(labelFromChanges('Setting', 'security.passwordPolicy', { _meta: { label: 'Password and sign-in' } }), 'Password and sign-in');
        assert.equal(labelFromChanges('Setting', 'security.passwordPolicy', {}), 'security.passwordPolicy');
        assert.equal(labelFromChanges('Import', 'imp1', { fileName: 'leads.xlsx' }), 'leads.xlsx');
        assert.equal(labelFromChanges('AuditExport', 'e1', { format: 'csv', fileName: 'audit-log-2026-11-23-1131.csv' }), 'audit-log-2026-11-23-1131.csv');
    });
    it('is undefined when nothing names the record', () => {
        assert.equal(labelFromChanges('Lead', 'id', {}), undefined);
        assert.equal(labelFromChanges('Lead', 'id', 'not an object'), undefined);
    });
});

describe('record merge entries (DAT-02)', () => {
    const merge = {
        mobile: { from: '', to: '+919811234567' },
        _merge: { mergeId: 'm1', role: 'survivor', label: 'Asha Rao', code: 'LD-0007', loser: { id: 'l', code: 'LD-0012', label: 'Asha R' }, counts: { 'Activity.relatedId': 3 }, mode: 'inline' },
        _duplicatesAcknowledged: [{ ruleId: 'leads.email' }],
    };

    it('MERGE is a diff whose changed fields leave out _merge', () => {
        assert.equal(changedFieldsOf('MERGE', merge), '|mobile|');
        assert.equal(changedFieldsOf('MERGED_INTO', { _merge: { mergeId: 'm1' } }), null);
    });

    it('MERGE and MERGED_INTO are NOTICE', () => {
        assert.equal(severityFor('MERGE', 'DATA'), 'NOTICE');
        assert.equal(severityFor('MERGED_INTO', 'DATA'), 'NOTICE');
    });

    it('labels a merge entry from its own label in _merge when the diff names nothing', () => {
        assert.equal(labelFromChanges('Lead', 'x', merge), 'Asha Rao');
        assert.equal(labelFromChanges('Organization', 'x', { _merge: { label: 'ACME LTD' } }), 'ACME LTD');
        assert.equal(labelFromChanges('Contact', 'x', { name: { from: 'A', to: 'B' }, _merge: { label: 'Old' } }), 'B');
    });
});
