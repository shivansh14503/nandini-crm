import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ScannerUnavailableError, type ScanVerdict } from '../../services/virusScanner.js';
import { HttpError } from '../../utils/httpError.js';
import type { VirusFoundSignal } from '../security-alerts/securityAlert.signals.js';
import { assertNotInfected, scanUpload, type ScanDeps } from './uploadScan.js';

const ctx = { kind: 'opportunities' as const, fileName: 'po.pdf', username: 'ravi' };
const data = Buffer.from('%PDF-1.7');

function deps(answer: ScanVerdict | 'down' | 'off', whenDown: 'block' | 'allow' = 'block') {
    const infected: VirusFoundSignal[] = [];
    const d: ScanDeps = {
        options: () => (answer === 'off' ? null : { host: 'clamav', port: 3310, timeoutMs: 1000 }),
        whenDown: () => whenDown,
        scan: async () => {
            if (answer === 'down' || answer === 'off') throw new ScannerUnavailableError('connect ECONNREFUSED');
            return answer;
        },
        onInfected: async (s) => {
            infected.push(s);
        },
    };
    return { d, infected };
}
const code = (c: string) => (err: unknown) => err instanceof HttpError && err.code === c;

describe('scanUpload (CRM-344)', () => {
    it('clean files are saved as clean; with scanning off as unscanned', async () => {
        assert.equal(await scanUpload(data, ctx, deps({ result: 'clean' }).d), 'clean');
        assert.equal(await scanUpload(data, ctx, deps('off').d), 'unscanned');
    });

    it('refuses an infected file, after reporting who uploaded what', async () => {
        const { d, infected } = deps({ result: 'infected', signature: 'Win.Test.EICAR_HDB-1' });
        await assert.rejects(scanUpload(data, ctx, d), (err: unknown) => code('VIRUS_FOUND')(err) && (err as HttpError).statusCode === 422 && /EICAR/.test((err as Error).message));
        assert.deepEqual(infected, [{ kind: 'opportunities', whereLabel: 'Opportunity document', fileName: 'po.pdf', signature: 'Win.Test.EICAR_HDB-1', sizeBytes: data.length, username: 'ravi', stored: false }]);
    });

    it('scanner down or erroring: refused by default, stored unscanned with VIRUS_SCAN_WHEN_DOWN=allow', async () => {
        await assert.rejects(scanUpload(data, ctx, deps('down').d), code('VIRUS_SCANNER_UNAVAILABLE'));
        await assert.rejects(scanUpload(data, ctx, deps({ result: 'error', message: 'INSTREAM size limit exceeded.' }).d), code('VIRUS_SCANNER_UNAVAILABLE'));
        assert.equal(await scanUpload(data, ctx, deps('down', 'allow').d), 'unscanned');
    });

    it('blocks downloads of files the rescan found infected', () => {
        assert.throws(() => assertNotInfected('infected'), code('FILE_INFECTED'));
        for (const ok of ['clean', 'unscanned', null]) assertNotInfected(ok);
    });
});
