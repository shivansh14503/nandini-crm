import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { clamd, ScannerUnavailableError, type ClamdOptions, type ScanVerdict } from '../../services/virusScanner.js';
import { HttpError } from '../../utils/httpError.js';
import { noteVirusFound, type VirusFoundSignal } from '../security-alerts/securityAlert.signals.js';

/**
 * Virus scanning of every stored upload (CRM-344): record files (opportunity Upload Doc, development project files),
 * profile photos, PDF template images, the company logo and files attached to a customer email (code review S15, scanned
 * before sending; nothing is stored). Each upload is scanned in memory with ClamAV before it is
 * encrypted and saved:
 *   - clean → saved, `scanStatus` 'clean';
 *   - infected → refused (`422 VIRUS_FOUND`), nothing saved, audited and alerted to the Monitoring admins;
 *   - scanner off (no CLAMAV_HOST) → saved, 'unscanned';
 *   - scanner down or erroring → refused (`503 VIRUS_SCANNER_UNAVAILABLE`), or saved as 'unscanned' with
 *     VIRUS_SCAN_WHEN_DOWN=allow. `npm run files:scan` scans unscanned files later.
 */

/** What an upload is, for messages, the audit entry and the alert. */
export const UPLOAD_KINDS = {
    opportunities: 'Opportunity document',
    'development-projects': 'Development project file',
    'profile-photo': 'Profile photo',
    'pdf-image': 'PDF template image',
    'company-logo': 'Company logo',
    tickets: 'Ticket email attachment',
    'customer-email': 'Customer email attachment',
} as const;
export type UploadKind = keyof typeof UPLOAD_KINDS;

/** Stored on RecordFile / UserPhoto / PdfAsset. NULL = stored before CRM-344 (treated as unscanned). */
export type ScanStatus = 'clean' | 'unscanned' | 'infected';

export interface ScanDeps {
    /** clamd options, or null when scanning is off. */
    options(): ClamdOptions | null;
    whenDown(): 'block' | 'allow';
    scan(options: ClamdOptions, data: Buffer): Promise<ScanVerdict>;
    onInfected(signal: VirusFoundSignal): Promise<void>;
}

const liveDeps: ScanDeps = {
    options: () => (ENV.VIRUS_SCAN.HOST ? { host: ENV.VIRUS_SCAN.HOST, port: ENV.VIRUS_SCAN.PORT, timeoutMs: ENV.VIRUS_SCAN.TIMEOUT_MS } : null),
    whenDown: () => ENV.VIRUS_SCAN.WHEN_DOWN,
    scan: (options, data) => clamd.scan(options, data),
    onInfected: noteVirusFound,
};

/** The scanner's own answer on one file: clean, infected, or why it couldn't scan (null options = scanning off). */
export async function checkFile(data: Buffer, deps: Pick<ScanDeps, 'options' | 'scan'> = liveDeps): Promise<ScanVerdict | { result: 'off' } | { result: 'down'; message: string }> {
    const options = deps.options();
    if (!options) return { result: 'off' };
    try {
        return await deps.scan(options, data);
    } catch (err) {
        if (err instanceof ScannerUnavailableError) return { result: 'down', message: err.message };
        throw err;
    }
}

/**
 * Scans an upload before it is saved. Returns the status to store with it; throws `422 VIRUS_FOUND` (after the audit
 * entry and alert) or `503 VIRUS_SCANNER_UNAVAILABLE`.
 */
export async function scanUpload(data: Buffer, ctx: { kind: UploadKind; fileName: string; username: string }, deps: ScanDeps = liveDeps): Promise<Exclude<ScanStatus, 'infected'>> {
    const verdict = await checkFile(data, deps);
    switch (verdict.result) {
        case 'clean':
            return 'clean';
        case 'off':
            return 'unscanned';
        case 'infected':
            await deps.onInfected({
                kind: ctx.kind,
                whereLabel: UPLOAD_KINDS[ctx.kind],
                fileName: ctx.fileName,
                signature: verdict.signature,
                sizeBytes: data.length,
                username: ctx.username,
                stored: false,
            });
            throw new HttpError(`This file contains a virus (${verdict.signature}) and was not uploaded. Your administrator has been told.`, 422, {
                code: 'VIRUS_FOUND',
                errors: [{ message: 'The file contains a virus.', path: ['data'] }],
            });
        case 'down':
        case 'error': {
            const reason = verdict.message;
            if (deps.whenDown() === 'allow') {
                logger.warn({ kind: ctx.kind, reason }, 'Virus scanner unavailable: upload stored unscanned (VIRUS_SCAN_WHEN_DOWN=allow)');
                return 'unscanned';
            }
            logger.error({ kind: ctx.kind, reason }, 'Virus scanner unavailable: upload refused');
            throw new HttpError("Uploads are paused because the virus scanner can't be reached. Try again in a few minutes, or ask your administrator.", 503, {
                code: 'VIRUS_SCANNER_UNAVAILABLE',
            });
        }
    }
}

/** Refuses a stored file the rescan marked infected (`403 FILE_INFECTED`). */
export function assertNotInfected(scanStatus: string | null): void {
    if (scanStatus === 'infected') {
        throw new HttpError('This file was found to contain a virus and can no longer be downloaded. Ask your administrator.', 403, { code: 'FILE_INFECTED' });
    }
}
