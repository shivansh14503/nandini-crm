import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { auditService } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { fileAad, fileCipher } from '../../services/fileCipher.js';
import { openStoredFile } from '../../services/storedFile.js';
import { assertNotInfected, scanUpload } from './uploadScan.js';
import { HttpError } from '../../utils/httpError.js';
import { canAccessRecord, ownsRecord } from '../shared/accessControl.js';
import { canAccessTicket } from '../helpdesk-teams/helpdeskTeam.access.js';
import { runInTransaction } from '../shared/transactions.js';
import { detectImageMime } from '../pdf/pdfAsset.service.js';

/**
 * Files uploaded to a record field (an opportunity's Upload Doc, a development project's files). The form uploads the
 * file as soon as it is picked (a multipart form, streamed: code review P3), keeps the returned id, and the record links it when saved. Each module
 * has its own types and size (`RECORD_FILE_RULES`); content is checked against the type by its first bytes wherever
 * the type has a signature. Contents are encrypted at rest with FILES_ENCRYPTION_KEY (fileCipher.ts, CRM-340), and a
 * file opens only for someone who may see a record it is on (or who uploaded it, until that record is saved). Files of
 * module `tickets` are the attachments of emails a helpdesk team's support mailbox received (SVC-02): never uploaded
 * here, they open for whoever may see the ticket.
 */

/** Content families, by the signature their bytes must start with. */
type Family = 'pdf' | 'image' | 'zip' | 'ole' | 'rar' | '7z' | 'text' | 'any';

/** Allowed extensions of a module: the type each is stored and served as, and the family its content must match. */
type TypeTable = Readonly<Record<string, { mime: string; family: Family }>>;

const OFFICE_TYPES: TypeTable = {
    pdf: { mime: 'application/pdf', family: 'pdf' },
    png: { mime: 'image/png', family: 'image' },
    jpg: { mime: 'image/jpeg', family: 'image' },
    jpeg: { mime: 'image/jpeg', family: 'image' },
    webp: { mime: 'image/webp', family: 'image' },
    // Office Open XML (zip) and legacy Office (OLE compound file).
    docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', family: 'zip' },
    xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', family: 'zip' },
    doc: { mime: 'application/msword', family: 'ole' },
    xls: { mime: 'application/vnd.ms-excel', family: 'ole' },
};

/**
 * Development projects (CRM-306) also take Tally files and archives: TCP (compiled TDL, no fixed signature), TDL and
 * other text files, and ZIP / RAR / 7Z archives of sample data.
 */
const DEV_PROJECT_TYPES: TypeTable = {
    ...OFFICE_TYPES,
    tcp: { mime: 'application/octet-stream', family: 'any' },
    tdl: { mime: 'text/plain', family: 'text' },
    txt: { mime: 'text/plain', family: 'text' },
    csv: { mime: 'text/csv', family: 'text' },
    xml: { mime: 'application/xml', family: 'text' },
    json: { mime: 'application/json', family: 'text' },
    zip: { mime: 'application/zip', family: 'zip' },
    rar: { mime: 'application/vnd.rar', family: 'rar' },
    '7z': { mime: 'application/x-7z-compressed', family: '7z' },
};

const MB = 1024 * 1024;

interface RecordFileRule {
    types: TypeTable;
    maxBytes: number;
    maxLabel: string;
    /** "Only … files are allowed." */
    typesMessage: string;
}

/** Each module whose records take files. */
export const RECORD_FILE_RULES = {
    opportunities: { types: OFFICE_TYPES, maxBytes: 10 * MB, maxLabel: '10 MB', typesMessage: 'Only PDF, image (PNG, JPEG, WebP), Word or Excel files are allowed.' },
    'development-projects': {
        types: DEV_PROJECT_TYPES,
        maxBytes: 25 * MB,
        maxLabel: '25 MB',
        typesMessage: 'Only TCP, TDL, text, CSV, XML, JSON, ZIP, RAR, 7Z, PDF, image, Word or Excel files are allowed.',
    },
} as const satisfies Record<string, RecordFileRule>;

export type RecordFileModule = keyof typeof RECORD_FILE_RULES;
export const RECORD_FILE_MODULES = Object.keys(RECORD_FILE_RULES) as [RecordFileModule, ...RecordFileModule[]];

/** The largest file any module takes (the upload route's body limit is set from it). */
export const RECORD_FILE_LARGEST_BYTES = Math.max(...Object.values(RECORD_FILE_RULES).map((r) => r.maxBytes));

/** The most bytes of a module's file the upload reads (its own limit once the form named the module, else the largest). */
export function recordFileByteLimit(module: string | undefined): number {
    return module !== undefined && Object.hasOwn(RECORD_FILE_RULES, module) ? RECORD_FILE_RULES[module as RecordFileModule].maxBytes : RECORD_FILE_LARGEST_BYTES;
}

/** The text fields of an upload form (the file itself comes as the form's `file` part). */
export const recordFileUploadSchema = z.object({
    module: z.enum(RECORD_FILE_MODULES, { error: `module must be one of: ${RECORD_FILE_MODULES.join(', ')}.` }),
    fileName: z.string({ error: 'File name is required.' }).trim().min(1, { message: 'File name is required.' }).max(200, { message: 'File name cannot exceed 200 characters.' }),
    /** What the browser called it; the stored type comes from the file's extension. */
    mimeType: z.string().trim().max(200).optional(),
});

/** An upload as the route read it: the form's fields and the file's bytes (`truncated` when it passed the limit). */
export interface RecordFileUpload {
    fields: unknown;
    data: Buffer;
    truncated: boolean;
}

export { RECORD_FILE_SELECT, toRecordFileDto, type RecordFileDto } from './recordFile.dto.js';
import { RECORD_FILE_SELECT, toRecordFileDto, type RecordFileDto } from './recordFile.dto.js';

const startsWith = (data: Buffer, bytes: number[]) => data.length >= bytes.length && bytes.every((b, i) => data[i] === b);

/** Whether `data` is content of `family` (by its first bytes). Pure. */
export function matchesFamily(data: Buffer, family: Family, declaredMime: string): boolean {
    switch (family) {
        case 'pdf':
            return data.subarray(0, 5).toString('latin1') === '%PDF-';
        case 'image':
            return detectImageMime(data) === declaredMime;
        case 'zip':
            return startsWith(data, [0x50, 0x4b, 0x03, 0x04]);
        case 'ole':
            return startsWith(data, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
        case 'rar':
            return startsWith(data, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07]);
        case '7z':
            return startsWith(data, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]);
        case 'text':
            // Text has no signature; a NUL byte near the start means it is a binary file renamed.
            return !data.subarray(0, 8192).includes(0);
        case 'any':
            return true;
    }
}

/**
 * The type a file is stored as: by its extension, else (a file without a known extension) by the type the browser
 * declared, if that type has a signature to check. Null when `module` doesn't take it. Pure.
 */
export function recordFileType(module: RecordFileModule, fileName: string, declaredMime?: string): { mime: string; family: Family } | null {
    const ext = fileName.includes('.') ? (fileName.split('.').pop() ?? '').toLowerCase() : '';
    const types: TypeTable = RECORD_FILE_RULES[module].types;
    if (Object.hasOwn(types, ext)) return types[ext];
    return Object.values(types).find((t) => t.family !== 'any' && t.family !== 'text' && t.mime === declaredMime) ?? null;
}

/** Types shown in the browser (the rest download). */
const INLINE_TYPES: ReadonlySet<string> = new Set(Object.values(OFFICE_TYPES).filter((t) => t.family === 'pdf' || t.family === 'image').map((t) => t.mime));

type Owner = { assignedTo: string | null; createdBy: string };

/** The reads `get` makes (an object so tests can stub them). */
export const recordFileStore = {
    find: (id: string) =>
        prisma.recordFile.findUnique({ where: { id }, select: { data: true, encKeyId: true, scanStatus: true, mimeType: true, fileName: true, module: true, createdBy: true } }),
    /** Owners of the live opportunities whose document has this file. */
    async opportunitiesOf(fileId: string): Promise<Owner[]> {
        const rows = await prisma.document.findMany({
            where: { documentFileId: fileId, opportunity: { isDeleted: false } },
            select: { opportunity: { select: { assignedTo: true, createdBy: true } } },
        });
        return rows.map((r) => r.opportunity);
    },
    /** Owner columns of the live tickets whose emails carry this file (SVC-02). */
    async ticketsOf(fileId: string): Promise<{ assignedTo: string; createdBy: string; teamId: number | null }[]> {
        const rows = await prisma.ticketEmailAttachment.findMany({
            where: { fileId, email: { ticket: { isDeleted: false } } },
            select: { email: { select: { ticket: { select: { assignedTo: true, createdBy: true, teamId: true } } } } },
        });
        return rows.map((r) => r.email.ticket);
    },
    /** Owners of the live development projects that have this file. */
    async devProjectsOf(fileId: string): Promise<Owner[]> {
        const rows = await prisma.developmentProjectFile.findMany({
            where: { fileId, project: { isDeleted: false } },
            select: { project: { select: { assignedTo: true, createdBy: true } } },
        });
        return rows.map((r) => r.project);
    },
};

export const recordFileService = {
    async upload(upload: RecordFileUpload, user: AuthUser): Promise<RecordFileDto> {
        const input = recordFileUploadSchema.parse(upload.fields);
        const rule: RecordFileRule = RECORD_FILE_RULES[input.module];
        const type = recordFileType(input.module, input.fileName, input.mimeType);
        if (!type) throw HttpError.badRequest(rule.typesMessage, [{ message: rule.typesMessage, path: ['fileName'] }]);
        const { data } = upload;
        if (upload.truncated || data.length > rule.maxBytes) {
            throw HttpError.badRequest(`Files cannot exceed ${rule.maxLabel}.`, [{ message: `Files cannot exceed ${rule.maxLabel}.`, path: ['file'] }]);
        }
        if (data.length === 0) throw HttpError.badRequest('The file is empty.', [{ message: 'The file is empty.', path: ['file'] }]);
        if (!matchesFamily(data, type.family, type.mime)) {
            throw HttpError.badRequest("The file's content doesn't match its type. " + rule.typesMessage, [{ message: 'File type does not match its content.', path: ['fileName'] }]);
        }
        const mimeType = type.mime;
        const scanStatus = await scanUpload(data, { kind: input.module, fileName: input.fileName, username: user.username });

        // The id is made here because the encryption binds the content to its row.
        const id = randomUUID();
        const sealed = fileCipher.seal(data, fileAad('RecordFile', id));
        const row = await runInTransaction(async (tx) => {
            const created = await tx.recordFile.create({
                data: {
                    id,
                    module: input.module,
                    fileName: input.fileName,
                    mimeType,
                    sizeBytes: data.length,
                    data: new Uint8Array(sealed.data),
                    encKeyId: sealed.keyId,
                    scanStatus,
                    createdBy: user.username,
                },
                select: RECORD_FILE_SELECT,
            });
            await auditService.record(tx, {
                entityType: 'RecordFile',
                entityId: created.id,
                action: 'CREATE',
                changedBy: user.username,
                changes: { module: input.module, fileName: input.fileName, mimeType, sizeBytes: data.length },
            });
            return created;
        });
        return toRecordFileDto(row);
    },

    /**
     * A file's content (decrypted). It opens only for someone who may see a record it is on: a development project
     * (Development Projects View) or an opportunity (Opportunities View, or Documents View through its document). A
     * file on no saved record yet opens only for who uploaded it. Anyone else gets "not found", so ids can't be probed.
     */
    async get(id: string, user: AuthUser): Promise<{ data: Buffer; mimeType: string; fileName: string; inline: boolean }> {
        const row = await recordFileStore.find(id);
        if (!row) throw HttpError.notFound('File not found');
        const allowed =
            row.module === 'development-projects'
                ? await canOpenDevProjectFile(id, row.createdBy, user)
                : row.module === TICKET_EMAIL_FILE_MODULE
                  ? await canOpenTicketEmailFile(id, user)
                  : await canOpenOpportunityFile(id, row.createdBy, user);
        if (!allowed) throw HttpError.notFound('File not found');
        assertNotInfected(row.scanStatus);
        return { data: openStoredFile(Buffer.from(row.data), row.encKeyId, fileAad('RecordFile', id)), mimeType: row.mimeType, fileName: row.fileName, inline: INLINE_TYPES.has(row.mimeType) };
    },
};

async function canOpenOpportunityFile(fileId: string, uploadedBy: string, user: AuthUser): Promise<boolean> {
    const documents = await recordFileStore.opportunitiesOf(fileId);
    if (documents.length === 0) return ownsRecord(user, { createdBy: uploadedBy });
    return documents.some((o) => canAccessRecord(user, o, 'opportunities', 'view') || canAccessRecord(user, o, 'documents', 'view'));
}

/** An email attachment of a ticket (SVC-02): stored by the mailbox run, never uploaded; opens for who can see the ticket. */
export const TICKET_EMAIL_FILE_MODULE = 'tickets';

async function canOpenTicketEmailFile(fileId: string, user: AuthUser): Promise<boolean> {
    const tickets = await recordFileStore.ticketsOf(fileId);
    return tickets.some((t) => canAccessTicket(user, t, 'view'));
}

async function canOpenDevProjectFile(fileId: string, uploadedBy: string, user: AuthUser): Promise<boolean> {
    const projects = await recordFileStore.devProjectsOf(fileId);
    if (projects.length === 0) return ownsRecord(user, { createdBy: uploadedBy });
    return projects.some((p) => canAccessRecord(user, p, 'development-projects', 'view'));
}

/** Rejects a file id that isn't an upload for `module` (a value kept from before, `previousId`, always passes). */
export async function assertRecordFile(tx: TransactionClient, module: RecordFileModule, id: string | null | undefined, field: string, previousId?: string | null): Promise<void> {
    if (!id || id === previousId) return;
    const row = await tx.recordFile.findUnique({ where: { id }, select: { module: true } });
    if (!row || row.module !== module) {
        throw HttpError.badRequest('The uploaded file was not found. Upload it again.', [{ message: 'The uploaded file was not found. Upload it again.', path: [field] }]);
    }
}
