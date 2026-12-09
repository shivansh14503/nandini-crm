import { ENV } from '../config/env';
import type { ApiResponse } from '../types/api.types';
import { apiClient } from './apiClient';

/**
 * Admin › Data › File Export (CRM-345, `/api/admin/exports/files`). Mirrors backend exports/fileExport.service.ts:
 * every file uploaded to a record, as one password-protected (AES-256) ZIP the browser downloads.
 */

export type FileExportModule = 'opportunities' | 'development-projects';

export interface FileExportFilter {
    modules: FileExportModule[];
    /** YYYY-MM-DD: files uploaded on or after this day. */
    from?: string;
    /** YYYY-MM-DD: files uploaded on or before this day. */
    to?: string;
}

export interface FileExportPreview {
    files: number;
    totalBytes: number;
    byModule: { module: FileExportModule; label: string; files: number; bytes: number }[];
    /** Files the virus scan found infected: left out of the ZIP. */
    infected: number;
}

const BASE = '/api/admin/exports/files';

export const fileExportService = {
    async preview(filter: FileExportFilter): Promise<FileExportPreview> {
        return (await apiClient.post<ApiResponse<FileExportPreview>>(`${BASE}/preview`, filter)).data;
    },
    /** A one-time download ticket (2 minutes); the password is used for this ZIP only and never stored. */
    async createTicket(filter: FileExportFilter, password: string): Promise<FileExportPreview & { ticket: string; expiresInSeconds: number }> {
        return (await apiClient.post<ApiResponse<FileExportPreview & { ticket: string; expiresInSeconds: number }>>(`${BASE}/tickets`, { ...filter, password })).data;
    },
    downloadUrl(ticket: string): string {
        return `${ENV.API_URL}${BASE}/download/${encodeURIComponent(ticket)}`;
    },
};

/** A strong password from the browser's random generator: 20 characters, no look-alikes (0/O, 1/l/I). */
export function generateZipPassword(length = 20): string {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
    const limit = 256 - (256 % alphabet.length);
    const out: string[] = [];
    while (out.length < length) {
        const bytes = crypto.getRandomValues(new Uint8Array(length * 2));
        for (const b of bytes) {
            // Rejection sampling keeps every character equally likely.
            if (b < limit && out.length < length) out.push(alphabet[b % alphabet.length]);
        }
    }
    // Groups of 5 are easier to read out and type: "AbC12-dEf34-…".
    return out.join('').replace(/(.{5})(?=.)/g, '$1-');
}
