import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { afterEach, describe, it, mock } from 'node:test';
import { BlobReader, TextWriter, Uint8ArrayWriter, ZipReader, type FileEntry } from '@zip.js/zip.js';
import type { Response } from 'express';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import {
    fileExportService,
    fileExportStore,
    fileExportTicketSchema,
    indexCsv,
    previewOf,
    resetFileExportStateForTests,
    safeSegment,
    zipPaths,
    type ExportEntry,
} from './fileExport.service.js';

const at = new Date('2026-12-01T05:00:00Z');
const entry = (over: Partial<ExportEntry>): ExportEntry => ({
    fileId: 'f1',
    module: 'opportunities',
    record: 'OPP-0012 Acme Traders',
    field: 'Upload Doc',
    fileName: 'po.pdf',
    sizeBytes: 10,
    uploadedBy: 'ravi',
    uploadedAt: at,
    scanStatus: 'clean',
    ...over,
});
const admin: AuthUser = { id: 7, username: 'admin', role: 'Admin' };
const other: AuthUser = { id: 8, username: 'priya', role: 'Admin' };
const PASSWORD = 'Correct-Horse-42';

/** A stand-in for Express's response that collects the streamed bytes. */
function fakeResponse() {
    const chunks: Buffer[] = [];
    const headers: Record<string, string> = {};
    let status = 0;
    const stream = new Writable({
        write(chunk: Buffer, _enc, done) {
            chunks.push(Buffer.from(chunk));
            done();
        },
    });
    const res = Object.assign(stream, {
        status(code: number) {
            status = code;
            return res;
        },
        set(values: Record<string, string>) {
            Object.assign(headers, values);
            return res;
        },
    });
    const finished = new Promise<void>((resolve) => stream.on('finish', () => resolve()));
    return { res: res as unknown as Response, body: () => Buffer.concat(chunks), headers, status: () => status, finished };
}

describe('file export (CRM-345)', () => {
    afterEach(() => {
        mock.restoreAll();
        resetFileExportStateForTests();
    });

    it('names files safely and uniquely inside the ZIP', () => {
        assert.equal(safeSegment('a/b\\c:d*e?"f<g>h|'), 'a b c d e f g h');
        assert.equal(safeSegment('...'), 'file');
        const paths = zipPaths([
            entry({}),
            entry({ fileName: 'PO.pdf' }),
            entry({ module: 'development-projects', record: 'DP-0004 Sharma Steels', field: 'Sample Data', fileName: 'data.zip' }),
        ]);
        assert.deepEqual(paths, ['Opportunities/OPP-0012 Acme Traders/po.pdf', 'Opportunities/OPP-0012 Acme Traders/PO (2).pdf', 'Development Projects/DP-0004 Sharma Steels/Sample Data/data.zip']);
    });

    it('lists every file in _index.csv, infected ones as left out, formulas defused', () => {
        const csv = indexCsv([entry({}), entry({ fileName: '=cmd.pdf', scanStatus: 'infected' })], ['Opportunities/x/po.pdf', null]);
        const lines = csv.replace('﻿', '').trim().split('\r\n');
        assert.equal(lines.length, 3);
        assert.match(lines[1], /^Opportunities\/x\/po\.pdf,Opportunities,OPP-0012 Acme Traders,Upload Doc,po\.pdf,10,ravi,2026-12-01T05:00:00\.000Z,clean$/);
        assert.match(lines[2], /^LEFT OUT: infected,.*,'=cmd\.pdf,.*,infected$/);
        const p = previewOf([entry({}), entry({ scanStatus: 'infected' }), entry({ module: 'development-projects', sizeBytes: 5 })], ['opportunities', 'development-projects']);
        assert.equal(p.files, 2);
        assert.equal(p.totalBytes, 15);
        assert.equal(p.infected, 1);
    });

    it('asks for a real password and at least one module', () => {
        assert.equal(fileExportTicketSchema.safeParse({ modules: ['opportunities'], password: 'short' }).success, false);
        assert.equal(fileExportTicketSchema.safeParse({ modules: [], password: PASSWORD }).success, false);
        assert.equal(fileExportTicketSchema.safeParse({ modules: ['opportunities'], from: '2026-12-09', to: '2026-12-01', password: PASSWORD }).success, false);
    });

    it('streams a password-protected ZIP once per ticket, only to the admin who asked, and audits it', async () => {
        mock.method(fileExportStore, 'list', async () => [entry({}), entry({ fileId: 'f2', fileName: 'virus.pdf', scanStatus: 'infected' })]);
        const reads: string[] = [];
        mock.method(fileExportStore, 'read', async (id: string) => {
            reads.push(id);
            return Buffer.from('%PDF-1.7 the purchase order');
        });
        const audited = mock.method(fileExportStore, 'audit', async () => undefined);

        const { ticket, files, infected } = await fileExportService.createTicket({ modules: ['opportunities'], password: PASSWORD }, admin);
        assert.equal(files, 1);
        assert.equal(infected, 1);
        await assert.rejects(fileExportService.download(ticket, other, fakeResponse().res), (e: unknown) => e instanceof HttpError && e.statusCode === 404);

        const out = fakeResponse();
        await fileExportService.download(ticket, admin, out.res);
        await out.finished;
        assert.equal(out.status(), 200);
        assert.equal(out.headers['Content-Type'], 'application/zip');
        assert.deepEqual(reads, ['f1'], 'the infected file is never read');

        const reader = new ZipReader(new BlobReader(new Blob([out.body()])), { password: PASSWORD });
        const zipEntries = (await reader.getEntries()) as FileEntry[];
        assert.deepEqual(zipEntries.map((e) => e.filename), ['_index.csv', 'Opportunities/OPP-0012 Acme Traders/po.pdf']);
        assert.ok(zipEntries.every((e) => e.encrypted));
        const pdf = zipEntries[1];
        assert.equal(Buffer.from(await pdf.getData(new Uint8ArrayWriter())).toString(), '%PDF-1.7 the purchase order');
        assert.match(await zipEntries[0].getData(new TextWriter()), /LEFT OUT: infected/);
        await assert.rejects(new ZipReader(new BlobReader(new Blob([out.body()])), { password: 'wrong-password-1' }).getEntries().then((e) => (e[1] as FileEntry).getData(new Uint8ArrayWriter())));

        assert.equal(audited.mock.callCount(), 1);
        assert.deepEqual(audited.mock.calls[0].arguments[0], { username: 'admin', module: 'files', rows: 1, total: 1, truncated: false, selection: 'view', format: 'zip' });
        // Used once.
        await assert.rejects(fileExportService.download(ticket, admin, fakeResponse().res), (e: unknown) => e instanceof HttpError && e.statusCode === 404);
    });
});
