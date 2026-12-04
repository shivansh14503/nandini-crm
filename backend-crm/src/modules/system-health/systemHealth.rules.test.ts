import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    backupAgeHours,
    backupLevel,
    backupsPermissionHint,
    backupTitle,
    drillOverdue,
    automaticStorageLimit,
    effectiveStorageLimit,
    EXPRESS_2025_DATA_LIMIT_BYTES,
    EXPRESS_LEGACY_DATA_LIMIT_BYTES,
    expressDataLimitBytes,
    formatBytes,
    logBackupsExpected,
    normalizeSteps,
    projection,
    quietBlocks,
    RESTORE_DRILL_STEPS,
    sqlServerMajorVersion,
    storageLevel,
    storagePercent,
    storageTitle,
    tablesPermissionHint,
    warningAdvice,
    warningDedupeKey,
} from './systemHealth.rules.js';

const GB = 1024 ** 3;
const LIMIT = EXPRESS_LEGACY_DATA_LIMIT_BYTES;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = new Date('2026-12-04T10:00:00.000Z');

describe('the size limit in force (CRM-259)', () => {
    it('reads the major version of SERVERPROPERTY(ProductVersion)', () => {
        assert.equal(sqlServerMajorVersion('15.0.2000.5'), 15);
        assert.equal(sqlServerMajorVersion('16.0.1000.6'), 16);
        assert.equal(sqlServerMajorVersion('17.0.1000.7'), 17);
        assert.equal(sqlServerMajorVersion(' 18.0.100.1 '), 18);
        assert.equal(sqlServerMajorVersion('17'), 17);
        for (const garbage of ['', 'garbage', 'v17.0', '17a.0', 'SQL Server 2025', null, undefined]) assert.equal(sqlServerMajorVersion(garbage), null, String(garbage));
    });

    it('caps Express at 10 GB up to SQL Server 2022 and 50 GB from SQL Server 2025 (17.x)', () => {
        assert.equal(EXPRESS_LEGACY_DATA_LIMIT_BYTES, 10 * 1024 * 1024 * 1024, '10 × 1024 MB');
        assert.equal(EXPRESS_2025_DATA_LIMIT_BYTES, 50 * 1024 * 1024 * 1024);
        assert.equal(expressDataLimitBytes('15.0.2000.5'), 10 * GB, 'SQL Server 2019');
        assert.equal(expressDataLimitBytes('16.0.1000.6'), 10 * GB, 'SQL Server 2022');
        assert.equal(expressDataLimitBytes('17.0.1000.7'), 50 * GB, 'SQL Server 2025');
        assert.equal(expressDataLimitBytes('18.0.100.1'), 50 * GB, 'a later version keeps at least the 2025 cap');
    });

    it('falls back to the lower 10 GB when the version can’t be read', () => {
        assert.equal(expressDataLimitBytes('garbage'), 10 * GB);
        assert.equal(expressDataLimitBytes(''), 10 * GB);
        assert.equal(expressDataLimitBytes(null), 10 * GB);
    });

    it('has no automatic limit off Express', () => {
        assert.deepEqual(automaticStorageLimit({ engineEdition: 3, productVersion: '17.0.1000.7' }), { limitBytes: null, source: 'none' });
        assert.deepEqual(automaticStorageLimit({ engineEdition: null, productVersion: '16.0' }), { limitBytes: null, source: 'none' });
        assert.deepEqual(automaticStorageLimit({ engineEdition: 4, productVersion: '17.0.1000.7' }), { limitBytes: 50 * GB, source: 'express_2025' });
        assert.deepEqual(automaticStorageLimit({ engineEdition: 4, productVersion: 'garbage' }), { limitBytes: 10 * GB, source: 'express' });
    });

    it('uses an admin’s own limit on any edition, else the edition’s cap, else none', () => {
        const express2025 = { engineEdition: 4, productVersion: '17.0.1000.7' };
        const express2022 = { engineEdition: 4, productVersion: '16.0.1000.6' };
        const standard = { engineEdition: 3, productVersion: '17.0.1000.7' };
        assert.deepEqual(effectiveStorageLimit(express2025, null), { limitBytes: 50 * GB, source: 'express_2025', automatic: { limitBytes: 50 * GB, source: 'express_2025' } });
        assert.deepEqual(effectiveStorageLimit(express2022, null), { limitBytes: 10 * GB, source: 'express', automatic: { limitBytes: 10 * GB, source: 'express' } });
        assert.deepEqual(effectiveStorageLimit(standard, null), { limitBytes: null, source: 'none', automatic: { limitBytes: null, source: 'none' } });
        assert.deepEqual(effectiveStorageLimit(express2025, 40), { limitBytes: 40 * GB, source: 'override', automatic: { limitBytes: 50 * GB, source: 'express_2025' } });
        assert.deepEqual(effectiveStorageLimit(standard, 200), { limitBytes: 200 * GB, source: 'override', automatic: { limitBytes: null, source: 'none' } });
        assert.equal(effectiveStorageLimit(express2022, undefined).source, 'express', 'missing = automatic');
        assert.equal(effectiveStorageLimit(express2022, 0).source, 'express', 'not a limit');
    });

    it('words a storage warning after the limit it was measured against', () => {
        const express = warningAdvice('storage', 'warning', { storageLimit: { limitBytes: 50 * GB, source: 'express_2025' } });
        assert.match(express.meaning, /towards the SQL Server Express limit of 50 GB of data\. When it is full, saving records/);
        assert.match(express.action, /paid SQL Server edition/);
        const own = warningAdvice('storage', 'critical', { storageLimit: { limitBytes: 40 * GB, source: 'override' } });
        assert.match(own.meaning, /^The database is close to the 40 GB size limit an admin set/);
        assert.match(own.action, /raise the limit in the warning settings/);
        assert.doesNotMatch(warningAdvice('storage', 'warning').meaning, /\d+ GB/, 'no size without a limit');
        assert.match(warningAdvice('backup', 'stale', { neverBackedUp: true }).meaning, /no full backup/);
    });
});

describe('storage level against the cap', () => {
    it('warns at 70% and is critical at 85% of the data in use', () => {
        assert.equal(storageLevel(LIMIT * 0.699, LIMIT), 'ok');
        assert.equal(storageLevel(LIMIT * 0.7, LIMIT), 'warning');
        assert.equal(storageLevel(LIMIT * 0.849, LIMIT), 'warning');
        assert.equal(storageLevel(LIMIT * 0.85, LIMIT), 'critical');
        assert.equal(storageLevel(LIMIT * 1.01, LIMIT), 'critical');
        assert.equal(storageLevel(0, LIMIT), 'ok');
    });

    it('has no limit off Express', () => {
        assert.equal(storageLevel(50 * GB, null), 'no_limit');
        assert.equal(storagePercent(50 * GB, null), null);
    });

    it('reports the percentage with one decimal', () => {
        assert.equal(storagePercent(7.2 * GB, LIMIT), 72);
        assert.equal(storagePercent(LIMIT * 0.6994, LIMIT), 69.9);
    });

    it('titles the warning with the percentage rounded down and sizes in GB', () => {
        assert.equal(storageTitle(7.2 * GB, LIMIT), 'Database is 72% full (7.2 GB of 10 GB)');
        assert.equal(storageTitle(LIMIT * 0.8499, LIMIT), 'Database is 84% full (8.5 GB of 10 GB)');
        assert.equal(formatBytes(640 * 1024 * 1024), '640 MB');
        assert.equal(formatBytes(1536), '1.5 KB');
        assert.equal(formatBytes(0), '0 B');
    });
});

describe('backup level', () => {
    it('is stale once the last full backup is more than the max age old', () => {
        assert.equal(backupLevel(new Date(NOW.getTime() - 26 * HOUR), NOW, 26), 'ok', 'exactly 26 hours is still fine');
        assert.equal(backupLevel(new Date(NOW.getTime() - 26 * HOUR - 60_000), NOW, 26), 'stale');
        assert.equal(backupLevel(new Date(NOW.getTime() - 2 * HOUR), NOW, 26), 'ok');
        assert.equal(backupLevel(new Date(NOW.getTime() - 7 * HOUR), NOW, 6), 'stale');
    });

    it('is stale when there was never a full backup', () => {
        assert.equal(backupLevel(null, NOW, 26), 'stale');
        assert.equal(backupAgeHours(null, NOW), null);
        assert.equal(backupTitle(null), 'No full backup on record');
    });

    it('gives the age in hours and a title', () => {
        assert.equal(backupAgeHours(new Date(NOW.getTime() - 31.25 * HOUR), NOW), 31.3);
        assert.equal(backupTitle(31.3), 'No full backup for 31 hours');
        assert.equal(backupTitle(1.2), 'No full backup for 1 hour');
        assert.equal(backupTitle(100), 'No full backup for 4 days');
    });

    it('expects log backups only in the FULL and BULK_LOGGED recovery models', () => {
        assert.equal(logBackupsExpected('FULL'), true);
        assert.equal(logBackupsExpected('BULK_LOGGED'), true);
        assert.equal(logBackupsExpected('SIMPLE'), false);
        assert.equal(logBackupsExpected(null), false);
    });
});

describe('projection', () => {
    const point = (day: string, gb: number) => ({ day, dataUsedBytes: gb * GB });

    it('needs at least 7 days between the first and last reading', () => {
        assert.deepEqual(projection([], LIMIT), { bytesPerDay: null, daysUntilFull: null });
        assert.deepEqual(projection([point('2026-12-01', 5)], LIMIT), { bytesPerDay: null, daysUntilFull: null });
        assert.deepEqual(projection([point('2026-11-28', 5), point('2026-12-04', 5.6)], LIMIT), { bytesPerDay: null, daysUntilFull: null });
    });

    it('projects the days left at the last 30 days’ growth', () => {
        // 1 GB in 10 days = 0.1 GB a day; 4 GB left → 40 days.
        const result = projection([point('2026-11-24', 5), point('2026-11-30', 5.5), point('2026-12-04', 6)], LIMIT);
        assert.equal(result.bytesPerDay, Math.round(0.1 * GB));
        assert.equal(result.daysUntilFull, 40);
        // Readings older than 30 days before the last one are left out.
        const old = projection([point('2026-09-01', 1), point('2026-11-24', 5), point('2026-12-04', 6)], LIMIT);
        assert.equal(old.bytesPerDay, Math.round(0.1 * GB));
    });

    it('says nothing about days left when the data isn’t growing, or there is no cap', () => {
        const shrinking = projection([point('2026-11-20', 6), point('2026-12-04', 5)], LIMIT);
        assert.ok(shrinking.bytesPerDay !== null && shrinking.bytesPerDay < 0);
        assert.equal(shrinking.daysUntilFull, null);
        assert.equal(projection([point('2026-11-20', 6), point('2026-12-04', 6)], LIMIT).daysUntilFull, null);
        assert.equal(projection([point('2026-11-20', 5), point('2026-12-04', 6)], null).daysUntilFull, null);
        assert.equal(projection([point('2026-11-20', 9), point('2026-12-04', 10.5)], LIMIT).daysUntilFull, 0);
    });
});

describe('warning dedupe keys and quiet periods', () => {
    it('buckets storage warnings per level and week, backup warnings per day', () => {
        const week = Math.floor(NOW.getTime() / (7 * DAY));
        const day = Math.floor(NOW.getTime() / DAY);
        assert.equal(warningDedupeKey('storage', 'warning', NOW), `storage:warning:${week}`);
        assert.equal(warningDedupeKey('storage', 'critical', NOW), `storage:critical:${week}`);
        assert.equal(warningDedupeKey('backup', 'stale', NOW), `backup:stale:${day}`);
    });

    it('stays quiet for a week after a storage warning of the same level, and a day after a backup warning', () => {
        const ago = (ms: number) => new Date(NOW.getTime() - ms);
        assert.equal(quietBlocks('storage', 'warning', [{ level: 'warning', createdAt: ago(6 * DAY) }], NOW), true);
        assert.equal(quietBlocks('storage', 'warning', [{ level: 'warning', createdAt: ago(7 * DAY + 1) }], NOW), false);
        assert.equal(quietBlocks('backup', 'stale', [{ level: 'stale', createdAt: ago(23 * HOUR) }], NOW), true);
        assert.equal(quietBlocks('backup', 'stale', [{ level: 'stale', createdAt: ago(25 * HOUR) }], NOW), false);
        assert.equal(quietBlocks('storage', 'warning', [], NOW), false);
    });

    it('announces a level that rises inside the quiet week at once; one that drops back says nothing', () => {
        const twoDaysAgo = new Date(NOW.getTime() - 2 * DAY);
        assert.equal(quietBlocks('storage', 'critical', [{ level: 'warning', createdAt: twoDaysAgo }], NOW), false);
        assert.equal(quietBlocks('storage', 'warning', [{ level: 'critical', createdAt: twoDaysAgo }], NOW), true);
        assert.equal(quietBlocks('storage', 'critical', [{ level: 'critical', createdAt: twoDaysAgo }], NOW), true);
    });
});

describe('restore drills', () => {
    it('has the seven checklist steps in order', () => {
        assert.deepEqual(
            RESTORE_DRILL_STEPS.map((s) => s.key),
            ['pick_backup', 'verify', 'restore_copy', 'check_data', 'app_smoke', 'time_it', 'drop_copy'],
        );
        assert.deepEqual(normalizeSteps(['drop_copy', 'verify', 'nope', 'verify']), ['verify', 'drop_copy']);
    });

    it('is overdue with no drill or the last one over 90 days ago', () => {
        assert.equal(drillOverdue(null, '2026-12-04'), true);
        assert.equal(drillOverdue('2026-09-05', '2026-12-04'), false, '90 days');
        assert.equal(drillOverdue('2026-09-04', '2026-12-04'), true, '91 days');
    });
});

describe('permission hints', () => {
    it('names the user or login, bracketed', () => {
        assert.equal(tablesPermissionHint('crm_app'), 'GRANT VIEW DATABASE STATE TO [crm_app];');
        assert.equal(
            backupsPermissionHint('NANDINI\\crm'),
            'USE msdb; CREATE USER [NANDINI\\crm] FOR LOGIN [NANDINI\\crm]; GRANT SELECT ON dbo.backupset TO [NANDINI\\crm]; GRANT SELECT ON dbo.backupmediafamily TO [NANDINI\\crm]; GRANT SELECT ON dbo.restorehistory TO [NANDINI\\crm];',
        );
        assert.equal(tablesPermissionHint('odd]name'), 'GRANT VIEW DATABASE STATE TO [odd]]name];');
        assert.match(backupsPermissionHint(null), /\[<CRM login>\]/);
    });
});
