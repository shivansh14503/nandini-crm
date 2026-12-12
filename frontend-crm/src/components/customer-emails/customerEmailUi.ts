/** Shared bits of the customer email screens (COM-01). */

import type { ChipTone } from '@/components/settings/integrations/integrationUi';
import type { RecordEmailStatus } from '@/types/customerEmail.types';

export const hintSx = { fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.45 } as const;

export const fieldLabelSx = { display: 'block', fontSize: '0.74rem', fontWeight: 700, color: 'var(--crm-slate-700)', mb: 0.5 } as const;

/** "2.4 MB", "820 KB". */
export function fileSizeLabel(bytes: number): string {
    if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** The file's bytes, base64 encoded (no data: prefix). */
export function fileToBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const result = String(reader.result ?? '');
            resolve(result.slice(result.indexOf(',') + 1));
        };
        reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'));
        reader.readAsDataURL(file);
    });
}

const EMAIL_PATTERN = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

/** A plausible single email address (the server checks it properly). */
export const looksLikeEmail = (value: string): boolean => EMAIL_PATTERN.test(value.trim());

/** A sent email's chip by its email log status (customer emails, ticket acknowledgements). */
export const SEND_STATUS: Record<RecordEmailStatus, { tone: ChipTone; label: string }> = {
    sent: { tone: 'success', label: 'Sent' },
    queued: { tone: 'info', label: 'Queued' },
    sending: { tone: 'info', label: 'Sending' },
    failed: { tone: 'error', label: 'Not sent' },
    skipped: { tone: 'warning', label: 'Not sent' },
};
