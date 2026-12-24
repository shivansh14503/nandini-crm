import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { placeOf } from './pulse.places.js';

describe('placeOf', () => {
    it('reads the module and the record from the path', () => {
        assert.deepEqual(placeOf('/leads/abc-1/edit?tab=notes', null), { page: '/leads/abc-1/edit', module: 'leads', recordId: 'abc-1' });
        assert.deepEqual(placeOf('/leads', null), { page: '/leads', module: 'leads', recordId: null });
        assert.deepEqual(placeOf('/leads/new', null), { page: '/leads/new', module: 'leads', recordId: null });
    });

    it('takes the record of a drawer over the page under it', () => {
        assert.deepEqual(placeOf('/opportunities', { module: 'organizations', id: 'o1' }), { page: '/opportunities', module: 'organizations', recordId: 'o1' });
    });

    it('ignores a drawer that holds no record of the CRM, and an id that is none', () => {
        assert.deepEqual(placeOf('/admin/form-customization', { module: 'form-configs', id: 'leads' }), { page: '/admin/form-customization', module: 'admin', recordId: null });
        assert.deepEqual(placeOf('/leads', { module: 'leads', id: "x' OR 1=1" }), { page: '/leads', module: 'leads', recordId: null });
    });

    it('knows the pages that show no records, and calls the rest other', () => {
        assert.equal(placeOf('/dashboard', null).module, 'dashboard');
        assert.deepEqual(placeOf('/reports/standard/pipeline', null), { page: '/reports/standard/pipeline', module: 'reports', recordId: null });
        assert.equal(placeOf('/somewhere', null).module, 'other');
        assert.deepEqual(placeOf('https://elsewhere.test/leads', null), { page: '/', module: 'other', recordId: null });
    });

    it('says only that the CRM is in use when pages are not recorded', () => {
        assert.deepEqual(placeOf('/leads/abc', { module: 'leads', id: 'abc' }, false), { page: '/', module: 'other', recordId: null });
    });
});
