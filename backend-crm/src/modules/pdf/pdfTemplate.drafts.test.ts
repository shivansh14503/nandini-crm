import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { DOCUMENT_VERSION } from './document/index.js';
import { pdfTemplateService } from './pdfTemplate.service.js';
import { admin, baseDoc, changed, httpError, restoreDelegates, setup } from './testing/templateDb.js';

/** Draft and Publish (CRM-366) and version history (CRM-367) against the in-memory template double (testing/templateDb.ts). */

describe('PDF template drafts and publishing (CRM-366)', () => {
    let db: ReturnType<typeof setup>;
    beforeEach(() => {
        db = setup();
    });
    afterEach(() => {
        restoreDelegates();
        mock.restoreAll();
    });

    const create = (document = baseDoc()) => pdfTemplateService.create({ name: 'Export quote', module: 'QUOTATION', description: '', document }, admin);

    it('creating a template publishes its version 1', async () => {
        const created = await create();
        assert.equal(created.publishedVersionNo, 1);
        assert.equal(created.hasDraft, false);
        assert.equal(created.draft, null);
        assert.deepEqual(
            db.versions.map((v) => [v.templateId, v.versionNo, v.schemaVersion, v.createdBy]),
            [[created.id, 1, DOCUMENT_VERSION, 'asha']],
        );
        assert.equal(db.versions[0].documentJson, db.templates[0].documentJson);
    });

    it('saving keeps the changes as a draft: what prints stays the published version', async () => {
        const created = await create();
        const published = db.templates[0].documentJson;
        const saved = await pdfTemplateService.update(created.id, { version: created.version, name: 'Export quote (EU)', document: changed(created.document) }, admin);
        assert.equal(saved.name, 'Export quote (EU)', 'the name applies at once');
        assert.equal(db.templates[0].documentJson, published);
        assert.equal(saved.hasDraft, true);
        assert.equal(saved.draftSavedBy, 'asha');
        assert.ok(saved.draftSavedAt);
        assert.deepEqual(saved.draft, changed(created.document));
        assert.deepEqual(saved.document, created.document);
        assert.equal(saved.publishedVersionNo, 1);
        assert.equal(db.versions.length, 1);
    });

    it('saving the published document again leaves no draft', async () => {
        const created = await create();
        const drafted = await pdfTemplateService.update(created.id, { version: created.version, document: changed(created.document) }, admin);
        const back = await pdfTemplateService.update(created.id, { version: drafted.version, document: created.document }, admin);
        assert.equal(back.hasDraft, false);
        assert.equal(back.draftSavedAt, null);
        assert.equal(db.templates[0].draftSavedBy, null);
    });

    it('publishing the saved draft makes it print as the next version, with its note', async () => {
        const created = await create();
        const drafted = await pdfTemplateService.update(created.id, { version: created.version, document: changed(created.document) }, admin);
        const published = await pdfTemplateService.publish(created.id, { version: drafted.version, note: 'Wider top margin' }, admin);
        assert.equal(published.publishedVersionNo, 2);
        assert.equal(published.hasDraft, false);
        assert.deepEqual(published.document, changed(created.document));
        assert.deepEqual(
            db.versions.map((v) => [v.versionNo, v.note]),
            [
                [1, null],
                [2, 'Wider top margin'],
            ],
        );
        assert.equal(db.versions[1].documentJson, db.templates[0].documentJson);
        const entry = db.audits.find((a) => a.action === 'PUBLISH');
        assert.ok(entry);
        assert.deepEqual((entry.changes as Record<string, unknown>).publishedVersionNo, { from: 1, to: 2 });
        assert.equal((entry.changes as Record<string, unknown>).note, 'Wider top margin');
    });

    it('publishing from the builder sends its document, unsaved changes included', async () => {
        const created = await create();
        const published = await pdfTemplateService.publish(created.id, { version: created.version, document: changed(created.document) }, admin);
        assert.equal(published.publishedVersionNo, 2);
        assert.deepEqual(published.document, changed(created.document));
        assert.equal(db.versions[1].note, null);
    });

    it('refuses to publish nothing new', async () => {
        const created = await create();
        await assert.rejects(pdfTemplateService.publish(created.id, { version: created.version }, admin), httpError(400, 'NOTHING_TO_PUBLISH'));
        await assert.rejects(pdfTemplateService.publish(created.id, { version: created.version, document: created.document }, admin), httpError(400, 'NOTHING_TO_PUBLISH'));
        assert.equal(db.versions.length, 1);
    });

    it('refuses a stale version and leaves no version row behind', async () => {
        const created = await create();
        await pdfTemplateService.update(created.id, { version: created.version, document: changed(created.document) }, admin);
        await assert.rejects(pdfTemplateService.publish(created.id, { version: created.version }, admin), httpError(409, 'VERSION_CONFLICT'));
        assert.equal(db.versions.length, 1);
        assert.equal(db.templates[0].publishedVersionNo, 1);
    });

    it('discarding the draft returns to the published version', async () => {
        const created = await create();
        const drafted = await pdfTemplateService.update(created.id, { version: created.version, document: changed(created.document) }, admin);
        const discarded = await pdfTemplateService.discardDraft(created.id, { version: drafted.version }, admin);
        assert.equal(discarded.hasDraft, false);
        assert.equal(discarded.draft, null);
        assert.equal(discarded.publishedVersionNo, 1);
        assert.ok(db.audits.some((a) => a.action === 'DISCARD_DRAFT'));
        // Nothing to discard: nothing changes, nothing is audited.
        const again = await pdfTemplateService.discardDraft(created.id, { version: discarded.version }, admin);
        assert.equal(again.version, discarded.version);
        assert.equal(db.audits.filter((a) => a.action === 'DISCARD_DRAFT').length, 1);
    });

    it('system templates cannot be published', async () => {
        const created = await create();
        db.templates[0].isSystem = true;
        await assert.rejects(pdfTemplateService.publish(created.id, { version: created.version, document: changed(created.document) }, admin), httpError(403));
    });

    it('a duplicate starts at version 1 from the published document, not the draft', async () => {
        const created = await create();
        await pdfTemplateService.update(created.id, { version: created.version, document: changed(created.document) }, admin);
        const copy = await pdfTemplateService.duplicate(created.id, {}, admin);
        assert.equal(copy.publishedVersionNo, 1);
        assert.equal(copy.hasDraft, false);
        assert.deepEqual(copy.document, created.document);
        const row = db.versions.find((v) => v.templateId === copy.id);
        assert.equal(row?.note, 'Copied from "Export quote" version 1');
    });

    describe('version history (CRM-367)', () => {
        /** A template with versions 1 and 2 published (2 prints) and no draft. */
        async function twoVersions() {
            const created = await create();
            const v2 = await pdfTemplateService.publish(created.id, { version: created.version, document: changed(created.document), note: 'Wider top margin' }, admin);
            return { created, v2 };
        }

        it('lists the versions newest first, marking the one that prints', async () => {
            const { created } = await twoVersions();
            const list = await pdfTemplateService.listVersions(created.id);
            assert.deepEqual(
                list.map((v) => [v.versionNo, v.isPublished, v.note, v.createdBy]),
                [
                    [2, true, 'Wider top margin', 'asha'],
                    [1, false, '', 'asha'],
                ],
            );
        });

        it('reads one version with its document; an unknown one is a 404', async () => {
            const { created } = await twoVersions();
            const v1 = await pdfTemplateService.getVersion({ id: created.id, versionNo: '1' });
            assert.deepEqual(v1.document, created.document);
            assert.equal(v1.isPublished, false);
            await assert.rejects(pdfTemplateService.getVersion({ id: created.id, versionNo: '9' }), httpError(404));
        });

        it('restores an older version into the draft: what prints stays the same', async () => {
            const { created, v2 } = await twoVersions();
            const restored = await pdfTemplateService.restoreVersion({ id: created.id, versionNo: '1' }, { version: v2.version }, admin);
            assert.equal(restored.publishedVersionNo, 2);
            assert.equal(restored.hasDraft, true);
            assert.deepEqual(restored.draft, created.document);
            assert.deepEqual(restored.document, changed(created.document));
            const entry = db.audits.at(-1);
            assert.equal(entry?.action, 'UPDATE');
            assert.equal((entry?.changes as Record<string, unknown>).reason, 'Restored version 1 as the draft');
        });

        it('restores and publishes in one step as the next version', async () => {
            const { created, v2 } = await twoVersions();
            const restored = await pdfTemplateService.restoreVersion({ id: created.id, versionNo: '1' }, { version: v2.version, publish: true }, admin);
            assert.equal(restored.publishedVersionNo, 3);
            assert.equal(restored.hasDraft, false);
            assert.deepEqual(restored.document, created.document);
            assert.equal(db.versions.find((v) => v.versionNo === 3)?.note, 'Restored version 1');
        });

        it('restoring the version that prints just drops the draft', async () => {
            const { created, v2 } = await twoVersions();
            const drafted = await pdfTemplateService.update(created.id, { version: v2.version, document: created.document }, admin);
            assert.equal(drafted.hasDraft, true);
            const restored = await pdfTemplateService.restoreVersion({ id: created.id, versionNo: '2' }, { version: drafted.version }, admin);
            assert.equal(restored.hasDraft, false);
            await assert.rejects(pdfTemplateService.restoreVersion({ id: created.id, versionNo: '2' }, { version: restored.version, publish: true }, admin), httpError(400, 'NOTHING_TO_PUBLISH'));
        });

        it('system templates cannot be restored', async () => {
            const { created, v2 } = await twoVersions();
            db.templates[0].isSystem = true;
            await assert.rejects(pdfTemplateService.restoreVersion({ id: created.id, versionNo: '1' }, { version: v2.version }, admin), httpError(403));
        });
    });
});
