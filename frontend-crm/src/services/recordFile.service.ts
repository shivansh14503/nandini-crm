import { ENV } from '../config/env';
import type { ApiResponse } from '../types/api.types';
import { RECORD_FILE_RULES, type RecordFile, type RecordFileModule } from '../types/recordFile.types';
import { ApiClientError, apiClient } from './apiClient';

const ENDPOINT = '/api/files';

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
        const data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(clientError('Could not read the file.'));
            reader.readAsDataURL(file);
        });
        const res = await apiClient.post<ApiResponse<RecordFile>>(ENDPOINT, { module, fileName: file.name, mimeType, data });
        return res.data;
    },

    /** Absolute URL of an uploaded file (opens with the session cookie: PDFs and images in the browser, others download). */
    fileUrl: (file: Pick<RecordFile, 'id'>): string => `${ENV.API_URL}${ENDPOINT}/${encodeURIComponent(file.id)}`,
};
