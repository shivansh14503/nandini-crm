import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { ensurePdfTemplatesSeeded } from './pdfTemplate.seed.js';
import { pdfTemplateService } from './pdfTemplate.service.js';
import { SYSTEM_TEMPLATES } from './systemTemplates/index.js';
import { admin, baseDoc, restoreDelegates, setup } from './testing/templateDb.js';

/** Deleting built-in (system) templates (CRM-765) against the in-memory template double (testing/templateDb.ts). */

describe('built-in PDF templates', () => {
    let db: ReturnType<typeof setup>;
    beforeEach(async () => {
        db = setup();
        await ensurePdfTemplatesSeeded();
    });
    afterEach(() => {
        restoreDelegates();
        mock.restoreAll();
    });

    const lead = () => db.templates.find((t) => t.isSystem && t.module === 'LEAD')!;

    it('can be deleted, and the deletion is audited', async () => {
        await pdfTemplateService.remove(lead().id, admin);
        assert.equal(lead().isDeleted, true);
        assert.equal(lead().isActive, false);
        assert.ok(lead().deletedAt);
        assert.ok(db.audits.some((a) => a.action === 'DELETE' && a.entityId === lead().id));
    });

    it('stay deleted when the API restarts, also when the built-in layout changed', async () => {
        await pdfTemplateService.remove(lead().id, admin);
        lead().documentJson = JSON.stringify(baseDoc());
        const before = { ...lead() };
        await ensurePdfTemplatesSeeded();
        assert.deepEqual(lead(), before);
        assert.equal(db.templates.length, SYSTEM_TEMPLATES.length);
    });

    it('that are not deleted still get a changed layout, and keep their status', async () => {
        lead().documentJson = JSON.stringify(baseDoc());
        lead().isActive = false;
        await ensurePdfTemplatesSeeded();
        assert.notEqual(lead().documentJson, JSON.stringify(baseDoc()));
        assert.equal(lead().publishedVersionNo, 2);
        assert.equal(lead().isActive, false);
    });
});
