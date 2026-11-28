import { z } from 'zod';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { auditService } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { runInTransaction } from '../shared/transactions.js';
import { detectImageMime } from '../pdf/pdfAsset.service.js';
import { canAccessRecord } from '../shared/accessControl.js';

/**
 * Files uploaded to a record field (an opportunity's Upload Doc). The form uploads the file as soon as it is picked
 * (base64 JSON), keeps the returned id, and the record links it when saved. Content is checked against the declared
 * type by its first bytes. Reading a file follows the access of the records that link it (`canReadRecordFile`).
 */

/** Largest file a record field takes. */
export const RECORD_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const RECORD_FILE_MAX_LABEL = '10 MB';

/** Allowed types, by the signature their content must start with. */
const FILE_FAMILIES = {
    pdf: ['application/pdf'],
    image: ['image/png', 'image/jpeg', 'image/webp'],
    // Office Open XML (zip): .docx, .xlsx
    zip: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    // Legacy Office (OLE compound file): .doc, .xls
    ole: ['application/msword', 'application/vnd.ms-excel'],
} as const;

export const RECORD_FILE_MIME_TYPES = Object.values(FILE_FAMILIES).flat() as [string, ...string[]];

/** Modules whose records take files. */
export const RECORD_FILE_MODULES = ['opportunities'] as const;

const TYPES_MESSAGE = 'Only PDF, image (PNG, JPEG, WebP), Word or Excel files are allowed.';

export const recordFileUploadSchema = z.object({
    module: z.enum(RECORD_FILE_MODULES, { error: `module must be one of: ${RECORD_FILE_MODULES.join(', ')}.` }),
    fileName: z.string({ error: 'File name is required.' }).trim().min(1, { message: 'File name is required.' }).max(200, { message: 'File name cannot exceed 200 characters.' }),
    mimeType: z.enum(RECORD_FILE_MIME_TYPES, { error: TYPES_MESSAGE }),
    /** Base64 (optionally a full data: URI). */
    data: z
        .string({ error: 'File data is required.' })
        .min(4, { message: 'File data is required.' })
        .max(Math.ceil((RECORD_FILE_MAX_BYTES * 4) / 3) + 128, { message: `Files cannot exceed ${RECORD_FILE_MAX_LABEL}.` }),
});

export { RECORD_FILE_SELECT, toRecordFileDto, type RecordFileDto } from './recordFile.dto.js';
import { RECORD_FILE_SELECT, toRecordFileDto, type RecordFileDto } from './recordFile.dto.js';

function familyOf(data: Buffer): keyof typeof FILE_FAMILIES | null {
    if (data.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
    if (detectImageMime(data)) return 'image';
    if (data.length >= 4 && data[0] === 0x50 && data[1] === 0x4b && data[2] === 0x03 && data[3] === 0x04) return 'zip';
    if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) return 'ole';
    return null;
}

function decodeBase64(input: string): Buffer {
    const payload = input.replace(/^data:[\w/+.-]+;base64,/i, '').replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(payload) || payload.length % 4 === 1) {
        throw HttpError.badRequest('File data is not valid base64.', [{ message: 'Invalid file data.', path: ['data'] }]);
    }
    return Buffer.from(payload, 'base64');
}

/** What `canReadRecordFile` reads: the uploader and the opportunities whose documents link the file. */
export interface RecordFileAccess {
    createdBy: string;
    documents: readonly { opportunity: { assignedTo: string | null; createdBy: string | null; isDeleted: boolean } }[];
}

/**
 * Who may open a record file: anyone who may view a live opportunity whose document links it (Documents › View, or
 * Opportunities › View for the opportunity form's Upload Doc), with the same row-level rule as those records. A file
 * no live document links (just uploaded on a form that isn't saved yet) is only its uploader's; once its document is
 * removed or its opportunity deleted, nobody else can open it.
 */
export function canReadRecordFile(user: AuthUser, file: RecordFileAccess): boolean {
    const live = file.documents.map((d) => d.opportunity).filter((o) => !o.isDeleted);
    if (live.some((o) => canAccessRecord(user, o, 'documents', 'view') || canAccessRecord(user, o, 'opportunities', 'view'))) return true;
    return live.length === 0 && file.createdBy.trim().toLowerCase() === user.username.trim().toLowerCase();
}

/** Types shown in the browser (the rest download). */
const INLINE_TYPES: ReadonlySet<string> = new Set([...FILE_FAMILIES.pdf, ...FILE_FAMILIES.image]);

export const recordFileService = {
    async upload(body: unknown, user: AuthUser): Promise<RecordFileDto> {
        const input = recordFileUploadSchema.parse(body);
        const data = decodeBase64(input.data);
        if (data.length === 0) throw HttpError.badRequest('The file is empty.', [{ message: 'The file is empty.', path: ['data'] }]);
        if (data.length > RECORD_FILE_MAX_BYTES) {
            throw HttpError.badRequest(`Files cannot exceed ${RECORD_FILE_MAX_LABEL}.`, [{ message: `Files cannot exceed ${RECORD_FILE_MAX_LABEL}.`, path: ['data'] }]);
        }
        const family = familyOf(data);
        const declaredFamily = (Object.keys(FILE_FAMILIES) as (keyof typeof FILE_FAMILIES)[]).find((f) => (FILE_FAMILIES[f] as readonly string[]).includes(input.mimeType));
        const imageMismatch = family === 'image' && detectImageMime(data) !== input.mimeType;
        if (!family || family !== declaredFamily || imageMismatch) {
            throw HttpError.badRequest("The file's content doesn't match its type. " + TYPES_MESSAGE, [{ message: 'File type does not match its content.', path: ['mimeType'] }]);
        }

        const row = await runInTransaction(async (tx) => {
            const created = await tx.recordFile.create({
                data: { module: input.module, fileName: input.fileName, mimeType: input.mimeType, sizeBytes: data.length, data: new Uint8Array(data), createdBy: user.username },
                select: RECORD_FILE_SELECT,
            });
            await auditService.record(tx, {
                entityType: 'RecordFile',
                entityId: created.id,
                action: 'CREATE',
                changedBy: user.username,
                changes: { module: input.module, fileName: input.fileName, mimeType: input.mimeType, sizeBytes: data.length },
            });
            return created;
        });
        return toRecordFileDto(row);
    },

    /**
     * The file, for a user who may see it (`canReadRecordFile`); 404 otherwise, the same answer as a missing file, so an
     * id never tells someone without access that the file exists.
     */
    async get(id: string, user: AuthUser): Promise<{ data: Buffer; mimeType: string; fileName: string; inline: boolean }> {
        const access = await prisma.recordFile.findUnique({
            where: { id },
            select: {
                createdBy: true,
                documents: { select: { opportunity: { select: { assignedTo: true, createdBy: true, isDeleted: true } } } },
            },
        });
        if (!access || !canReadRecordFile(user, access)) throw HttpError.notFound('File not found');
        const row = await prisma.recordFile.findUnique({ where: { id }, select: { data: true, mimeType: true, fileName: true } });
        if (!row) throw HttpError.notFound('File not found');
        return { data: Buffer.from(row.data), mimeType: row.mimeType, fileName: row.fileName, inline: INLINE_TYPES.has(row.mimeType) };
    },
};

/**
 * Rejects a file id that isn't an upload for `module`, or that `user` may not open (`canReadRecordFile`), so a record
 * can't be used to reach someone else's file by linking its id. A value kept from before (`previousId`) always passes.
 */
export async function assertRecordFile(
    tx: TransactionClient,
    module: (typeof RECORD_FILE_MODULES)[number],
    id: string | null | undefined,
    field: string,
    user: AuthUser,
    previousId?: string | null,
): Promise<void> {
    if (!id || id === previousId) return;
    const row = await tx.recordFile.findUnique({
        where: { id },
        select: {
            module: true,
            createdBy: true,
            documents: { select: { opportunity: { select: { assignedTo: true, createdBy: true, isDeleted: true } } } },
        },
    });
    if (!row || row.module !== module || !canReadRecordFile(user, row)) {
        throw HttpError.badRequest('The uploaded file was not found. Upload it again.', [{ message: 'The uploaded file was not found. Upload it again.', path: [field] }]);
    }
}
