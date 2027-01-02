import { randomBytes } from 'node:crypto';
import { Writable } from 'node:stream';
import type { Response } from 'express';
import { z } from 'zod';
import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { fileAad } from '../../services/fileCipher.js';
import { openStoredFile } from '../../services/storedFile.js';
import type { AuthUser } from '../../types/user.types.js';
import { addDays, zonedStartOfDay } from '../../utils/zonedTime.js';
import { HttpError } from '../../utils/httpError.js';
import { contentDisposition } from '../pdf/pdfRender.service.js';
import { noteListExport } from '../security-alerts/securityAlert.signals.js';

/**
 * Admin › Data › File Export (CRM-345): every file uploaded to a record (opportunity documents, development project
 * files) as one password-protected ZIP (AES-256), for an admin holding the Data area.
 *
 *   1. The page sends the choice and a password the browser generated: `POST /api/admin/exports/files/tickets` →
 *      a one-time ticket, valid 2 minutes, for that admin only. The password lives only in this process's memory until
 *      the download starts, and is never stored or logged.
 *   2. The browser opens `GET /api/admin/exports/files/download/:ticket`: the files are read one at a time, decrypted
 *      (FILES_ENCRYPTION_KEY) and streamed into the ZIP straight to the browser. No unencrypted copy is written on the
 *      server. Files found infected (CRM-344) are left out and listed in `_index.csv` as left out.
 *   3. The export is audited like a list export (EXPORT on `ListExport:files`, format `zip`), so it shows in Export
 *      history, and a large one raises the Large export alert.
 *
 * The ZIP uses AES-256 (WinZip AE-2): 7-Zip, WinRAR, macOS Archive Utility (recent) and Linux `7z` open it; Windows
 * Explorer's built-in ZIP folder can't.
 */

/** The ZIP library, loaded by the first export, not with the API (CRM-769). */
async function loadZip() {
    const zip = await import('@zip.js/zip.js');
    zip.configure({ useWebWorkers: false });
    return zip;
}

export const FILE_EXPORT_MODULES = { opportunities: 'Opportunities', 'development-projects': 'Development Projects' } as const;
export type FileExportModule = keyof typeof FILE_EXPORT_MODULES;
const MODULE_KEYS = Object.keys(FILE_EXPORT_MODULES) as [FileExportModule, ...FileExportModule[]];

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-09.');

export const fileExportFilterSchema = z
    .object({
        modules: z.array(z.enum(MODULE_KEYS)).min(1, 'Pick at least one module.'),
        /** Files uploaded on or after this business day. */
        from: ymd.optional(),
        /** Files uploaded on or before this business day. */
        to: ymd.optional(),
    })
    .refine((f) => !f.from || !f.to || f.from <= f.to, { message: 'The start date must be on or before the end date.', path: ['from'] });
export type FileExportFilter = z.infer<typeof fileExportFilterSchema>;

export const fileExportTicketSchema = fileExportFilterSchema.and(
    z.object({ password: z.string().min(12, 'The password must be at least 12 characters.').max(128, 'The password can be at most 128 characters.') }),
);

/** One file of the export. */
export interface ExportEntry {
    fileId: string;
    module: FileExportModule;
    /** "OPP-0012 Acme Traders" / "DP-0004 Sharma Steels". */
    record: string;
    /** Development projects: the file's field ("Sample data"…); opportunities: "Upload Doc". */
    field: string;
    fileName: string;
    sizeBytes: number;
    uploadedBy: string;
    uploadedAt: Date;
    scanStatus: string | null;
}

const DEV_PROJECT_CATEGORY_LABELS: Record<string, string> = {
    sample_data: 'Sample Data',
    last_running_tdl: 'Last Running TDL',
    excel_template: 'Excel Template',
};
const categoryLabel = (category: string) =>
    DEV_PROJECT_CATEGORY_LABELS[category] ?? category.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

/** A safe file or folder name inside the ZIP: no path separators or characters Windows refuses, at most 120 chars. Pure. */
export function safeSegment(name: string): string {
    const cleaned = name
        .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^\.+|\.+$/g, '');
    return (cleaned || 'file').slice(0, 120).trim();
}

/** The path of each entry in the ZIP: `<Module>/<Record>/<Field>/<file>`, made unique with " (2)", " (3)". Pure. */
export function zipPaths(entries: readonly ExportEntry[]): string[] {
    const used = new Set<string>();
    return entries.map((e) => {
        const folder = [FILE_EXPORT_MODULES[e.module], safeSegment(e.record), ...(e.module === 'development-projects' ? [safeSegment(e.field)] : [])].join('/');
        const name = safeSegment(e.fileName);
        const dot = name.lastIndexOf('.');
        const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
        let candidate = `${folder}/${name}`;
        for (let n = 2; used.has(candidate.toLowerCase()); n += 1) candidate = `${folder}/${base} (${n})${ext}`;
        used.add(candidate.toLowerCase());
        return candidate;
    });
}

const csvCell = (value: string | number) => {
    const text = String(value);
    // Formula-looking text is prefixed so a spreadsheet never runs it.
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** `_index.csv`: one line per file, including the ones left out. Pure. */
export function indexCsv(entries: readonly ExportEntry[], paths: readonly (string | null)[]): string {
    const head = ['Path in ZIP', 'Module', 'Record', 'Field', 'Original file name', 'Size (bytes)', 'Uploaded by', 'Uploaded at (UTC)', 'Virus scan'];
    const lines = entries.map((e, i) =>
        [
            paths[i] ?? 'LEFT OUT: infected',
            FILE_EXPORT_MODULES[e.module],
            e.record,
            e.field,
            e.fileName,
            e.sizeBytes,
            e.uploadedBy,
            e.uploadedAt.toISOString(),
            e.scanStatus ?? 'not scanned',
        ]
            .map(csvCell)
            .join(','),
    );
    // BOM so Excel reads UTF-8 names correctly.
    return `﻿${[head.join(','), ...lines].join('\r\n')}\r\n`;
}

/** The files a filter matches (live records only), oldest first. */
async function listExportEntries(filter: FileExportFilter): Promise<ExportEntry[]> {
    const createdAt = {
        ...(filter.from ? { gte: zonedStartOfDay(filter.from, ENV.BUSINESS_TIMEZONE) } : {}),
        ...(filter.to ? { lt: zonedStartOfDay(addDays(filter.to, 1), ENV.BUSINESS_TIMEZONE) } : {}),
    };
    const fileSelect = { id: true, fileName: true, sizeBytes: true, createdBy: true, createdAt: true, scanStatus: true } as const;
    const entries: ExportEntry[] = [];
    if (filter.modules.includes('opportunities')) {
        const docs = await prisma.document.findMany({
            where: { documentFileId: { not: null }, opportunity: { isDeleted: false }, documentFile: { createdAt } },
            select: { documentFile: { select: fileSelect }, opportunity: { select: { opportunityCode: true, organizationName: true } } },
        });
        for (const d of docs) {
            if (!d.documentFile) continue;
            const f = d.documentFile;
            entries.push({
                fileId: f.id,
                module: 'opportunities',
                record: [d.opportunity.opportunityCode, d.opportunity.organizationName].filter(Boolean).join(' '),
                field: 'Upload Doc',
                fileName: f.fileName,
                sizeBytes: f.sizeBytes,
                uploadedBy: f.createdBy,
                uploadedAt: f.createdAt,
                scanStatus: f.scanStatus,
            });
        }
    }
    if (filter.modules.includes('development-projects')) {
        const files = await prisma.developmentProjectFile.findMany({
            where: { project: { isDeleted: false }, file: { createdAt } },
            select: { category: true, file: { select: fileSelect }, project: { select: { projectNumber: true, organizationName: true } } },
        });
        for (const d of files) {
            entries.push({
                fileId: d.file.id,
                module: 'development-projects',
                record: `${d.project.projectNumber} ${d.project.organizationName}`,
                field: categoryLabel(d.category),
                fileName: d.file.fileName,
                sizeBytes: d.file.sizeBytes,
                uploadedBy: d.file.createdBy,
                uploadedAt: d.file.createdAt,
                scanStatus: d.file.scanStatus,
            });
        }
    }
    return entries.sort((a, b) => a.uploadedAt.getTime() - b.uploadedAt.getTime() || a.record.localeCompare(b.record));
}

/** The reads the export makes (an object so tests can stub them). */
export const fileExportStore = {
    list: listExportEntries,
    /** One file's content, decrypted. */
    async read(fileId: string): Promise<Buffer | null> {
        const row = await prisma.recordFile.findUnique({ where: { id: fileId }, select: { data: true, encKeyId: true } });
        return row ? openStoredFile(Buffer.from(row.data), row.encKeyId, fileAad('RecordFile', fileId)) : null;
    },
    /** Audited like a list export (Export history, Large export alert). */
    audit: noteListExport,
};

export interface FileExportPreview {
    files: number;
    totalBytes: number;
    byModule: { module: FileExportModule; label: string; files: number; bytes: number }[];
    /** Files the virus scan found infected: left out of the ZIP. */
    infected: number;
}

/** Counts for the page before the download. Pure. */
export function previewOf(entries: readonly ExportEntry[], modules: readonly FileExportModule[]): FileExportPreview {
    const included = entries.filter((e) => e.scanStatus !== 'infected');
    return {
        files: included.length,
        totalBytes: included.reduce((sum, e) => sum + e.sizeBytes, 0),
        byModule: modules.map((module) => {
            const of = included.filter((e) => e.module === module);
            return { module, label: FILE_EXPORT_MODULES[module], files: of.length, bytes: of.reduce((sum, e) => sum + e.sizeBytes, 0) };
        }),
        infected: entries.length - included.length,
    };
}

// ── One-time download tickets ────────────────────────────────────────────────

interface Ticket {
    userId: number;
    filter: FileExportFilter;
    password: string;
    expiresAt: number;
}

const TICKET_TTL_MS = 2 * 60_000;
const tickets = new Map<string, Ticket>();
/** Admins with a download running now (one at a time each). */
const running = new Set<number>();

function sweepTickets(now = Date.now()): void {
    for (const [id, t] of tickets) if (t.expiresAt <= now) tickets.delete(id);
}

/** Takes a ticket (it works once): null when unknown, expired or someone else's. */
function takeTicket(id: string, user: AuthUser): Ticket | null {
    sweepTickets();
    const ticket = tickets.get(id);
    if (!ticket || ticket.userId !== user.id) return null;
    tickets.delete(id);
    return ticket;
}

const zipName = (now: Date) => `nandini-crm-files-${now.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-')}.zip`;

export const fileExportService = {
    async preview(body: unknown): Promise<FileExportPreview> {
        const filter = fileExportFilterSchema.parse(body);
        return previewOf(await fileExportStore.list(filter), filter.modules);
    },

    /** Step 1: a one-time ticket for the download (the password stays in memory only, until the download starts). */
    async createTicket(body: unknown, user: AuthUser): Promise<{ ticket: string; expiresInSeconds: number } & FileExportPreview> {
        const { password, ...filter } = fileExportTicketSchema.parse(body);
        const preview = previewOf(await fileExportStore.list(filter), filter.modules);
        if (preview.files === 0) throw HttpError.badRequest('No files match: pick other modules or dates.');
        sweepTickets();
        const ticket = randomBytes(24).toString('base64url');
        tickets.set(ticket, { userId: user.id, filter, password, expiresAt: Date.now() + TICKET_TTL_MS });
        return { ticket, expiresInSeconds: TICKET_TTL_MS / 1000, ...preview };
    },

    /** Step 2: streams the ZIP to `res`. Errors before the first byte answer as JSON; later ones end the download. */
    async download(ticketId: string, user: AuthUser, res: Response): Promise<void> {
        const ticket = takeTicket(ticketId, user);
        if (!ticket) throw HttpError.notFound('This download link has expired or was already used. Start the export again.');
        if (running.has(user.id)) throw HttpError.conflict('An export of yours is already downloading. Wait for it to finish.');
        running.add(user.id);
        try {
            const entries = await fileExportStore.list(ticket.filter);
            const paths = zipPaths(entries).map((p, i) => (entries[i].scanStatus === 'infected' ? null : p));
            const now = new Date();
            // Before the headers: a library that fails to load still answers as JSON.
            const { TextReader, Uint8ArrayReader, ZipWriter } = await loadZip();
            res.status(200).set({
                'Content-Type': 'application/zip',
                'Content-Disposition': contentDisposition('attachment', zipName(now)),
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff',
            });
            const zip = new ZipWriter(Writable.toWeb(res) as WritableStream<Uint8Array>, { password: ticket.password, encryptionStrength: 3, zip64: true, level: 6 });
            let written = 0;
            try {
                await zip.add('_index.csv', new TextReader(indexCsv(entries, paths)));
                for (let i = 0; i < entries.length; i += 1) {
                    const path = paths[i];
                    if (!path || res.destroyed) continue;
                    const e = entries[i];
                    // One file in memory at a time.
                    const content = await fileExportStore.read(e.fileId);
                    if (!content) continue;
                    await zip.add(path, new Uint8ArrayReader(new Uint8Array(content)), { lastModDate: e.uploadedAt });
                    written += 1;
                }
                await zip.close();
            } catch (err) {
                // Headers are sent: the only signal left is a cut download (the browser shows it as failed).
                logger.error({ err: (err as Error).message, written, total: entries.length }, 'File export stopped partway');
                res.destroy(err as Error);
            }
            await fileExportStore.audit({
                username: user.username,
                module: 'files',
                rows: written,
                total: paths.filter(Boolean).length,
                truncated: written < paths.filter(Boolean).length,
                selection: 'view',
                format: 'zip',
            });
        } finally {
            running.delete(user.id);
        }
    },
};

/** Tests only: forget every ticket and running export. */
export function resetFileExportStateForTests(): void {
    tickets.clear();
    running.clear();
}
