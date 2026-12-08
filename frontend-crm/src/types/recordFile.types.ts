/** A file uploaded to a record field (an opportunity's Upload Doc), as the API returns it. */
export interface RecordFile {
    id: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    /** API path of the file (`/api/files/<id>`). */
    url: string;
}

/** Modules whose records take files (backend-crm/src/modules/files/recordFile.service.ts RECORD_FILE_RULES). */
export type RecordFileModule = 'opportunities' | 'development-projects';

/** PDF, images, Word and Excel, by extension. */
const OFFICE_TYPES: Record<string, string> = {
    pdf: 'application/pdf',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

export interface RecordFileRule {
    /** Allowed extensions and the type each is sent as. */
    types: Readonly<Record<string, string>>;
    maxBytes: number;
    /** "PDF, image, Word or Excel · up to 10 MB" (the drop zone's second line). */
    summary: string;
    /** Message for a file of another type. */
    typesMessage: string;
}

const MB = 1024 * 1024;

/** What each module's file fields take, as the API enforces it. */
export const RECORD_FILE_RULES: Readonly<Record<RecordFileModule, RecordFileRule>> = {
    opportunities: {
        types: OFFICE_TYPES,
        maxBytes: 10 * MB,
        summary: 'PDF, image, Word or Excel · up to 10 MB',
        typesMessage: 'Only PDF, image (PNG, JPEG, WebP), Word or Excel files can be uploaded.',
    },
    'development-projects': {
        types: {
            ...OFFICE_TYPES,
            tcp: 'application/octet-stream',
            tdl: 'text/plain',
            txt: 'text/plain',
            csv: 'text/csv',
            xml: 'application/xml',
            json: 'application/json',
            zip: 'application/zip',
            rar: 'application/vnd.rar',
            '7z': 'application/x-7z-compressed',
        },
        maxBytes: 25 * MB,
        summary: 'TCP, TDL, ZIP, RAR, 7Z, Excel, Word, PDF, text or image · up to 25 MB',
        typesMessage: 'Only TCP, TDL, text, CSV, XML, JSON, ZIP, RAR, 7Z, PDF, image, Word or Excel files can be uploaded.',
    },
};

/** `accept` attribute of a module's file picker. */
export const recordFileAccept = (module: RecordFileModule): string =>
    Object.keys(RECORD_FILE_RULES[module].types)
        .map((ext) => `.${ext}`)
        .join(',');

/** Whether a value is an uploaded file (form values and API records hold the object). */
export const isRecordFile = (value: unknown): value is RecordFile =>
    Boolean(value) && typeof value === 'object' && typeof (value as RecordFile).id === 'string' && typeof (value as RecordFile).fileName === 'string';

/** 1536 → '1.5 KB'. */
export function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
