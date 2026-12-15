import { ENV } from '../config/env';
import type { ApiResponse } from '../types/api.types';
import { RECORD_FILE_RULES, type RecordFile, type RecordFileModule } from '../types/recordFile.types';
import { ApiClientError, apiClient } from './apiClient';

const ENDPOINT = '/api/files';

/** How long one upload may take (a 25 MB file on a slow connection). */
const UPLOAD_TIMEOUT_MS = 5 * 60_000;

const clientError = (message: string) => new ApiClientError(message, undefined, { message });

/** Files uploaded to record fields (an opportunity's Upload Doc, a development project's files): uploaded when picked, linked when the record saves. */
export const recordFileService = {
    upload: async (file: File, module: RecordFileModule): Promise<RecordFile> => {
        const rule = RECORD_FILE_RULES[module];
        const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
        // The type goes by the extension (browsers leave `type` empty or vague for Office and Tally files).
        const mimeType = file.name.includes('.') ? rule.types[ext] : undefined;
        if (!mimeType) throw clientError(rule.typesMessage);
        if (file.size === 0) throw clientError('The file is empty.');
        if (file.size > rule.maxBytes) throw clientError(`Files cannot exceed ${Math.round(rule.maxBytes / (1024 * 1024))} MB.`);
        // A multipart form streams the file as it is (no base64 text, a third smaller); `module` goes first so the
        // server reads at most that module's limit. Large files on a slow line get longer than the usual 30 s.
        const form = new FormData();
        form.append('module', module);
        form.append('mimeType', mimeType);
        form.append('file', file, file.name);
        const res = await apiClient.postForm<ApiResponse<RecordFile>>(ENDPOINT, form, { signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS) });
        return res.data;
    },

    /** Absolute URL of an uploaded file (opens with the session cookie: PDFs and images in the browser, others download). */
    fileUrl: (file: Pick<RecordFile, 'id'>): string => `${ENV.API_URL}${ENDPOINT}/${encodeURIComponent(file.id)}`,
};
