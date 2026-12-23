import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Prisma } from '../../../generated/prisma/client.js';
import { addDays, dayTextSql, measureSql, periodLabel, periodSql, utcOffsetMinutes } from './reportSql.js';

/** RPT-02: SQL pieces of summary reports. */

const expr = Prisma.raw('[l].[createdAt]');
const T = '2026-12-08';
const text = (sql: Prisma.Sql) => sql.sql.replace(/\s+/g, ' ');

describe('utcOffsetMinutes', () => {
    it('is the zone offset at an instant', () => {
        assert.equal(utcOffsetMinutes('Asia/Kolkata', new Date('2026-12-08T10:00:00Z')), 330);
        assert.equal(utcOffsetMinutes('UTC', new Date('2026-12-08T10:00:00Z')), 0);
        assert.equal(utcOffsetMinutes('Europe/London', new Date('2026-07-01T10:00:00Z')), 60);
    });

    it('is the same in every second of a minute', () => {
        for (const second of ['01', '29', '30', '31', '59']) assert.equal(utcOffsetMinutes('Asia/Kolkata', new Date(`2026-12-08T10:00:${second}.500Z`)), 330);
    });
});

describe('dayTextSql', () => {
    it('moves an instant to the business clock and keeps a DATE or text day as it is', () => {
        assert.equal(text(dayTextSql(expr, 'timestamp', 330)), 'CONVERT(NVARCHAR(10), DATEADD(MINUTE, 330, [l].[createdAt]), 23)');
        assert.equal(text(dayTextSql(expr, 'day', 330)), 'CONVERT(NVARCHAR(10), [l].[createdAt], 23)');
        assert.match(text(dayTextSql(expr, 'text', 330)), /LIKE '\[0-9\]\[0-9\]\[0-9\]\[0-9\]-/);
    });

    it('never puts a non-integer offset in the SQL text', () => {
        assert.equal(text(dayTextSql(expr, 'timestamp', 1.5)), 'CONVERT(NVARCHAR(10), DATEADD(MINUTE, 0, [l].[createdAt]), 23)');
    });
});

describe('periodSql', () => {
    const day = Prisma.raw('[d]');
    it('keys each period so it sorts in time order', () => {
        assert.equal(text(periodSql(day, 'day', T)), '[d]');
        assert.equal(text(periodSql(day, 'month', T)), 'LEFT([d], 7)');
        assert.equal(text(periodSql(day, 'year', T)), 'LEFT([d], 4)');
        assert.match(text(periodSql(day, 'quarter', T)), /'-Q'/);
        // Monday weeks whatever DATEFIRST says.
        assert.match(text(periodSql(day, 'week', T)), /DATEDIFF\(DAY, '19000101'/);
    });
    it('sorts a day against today for "due", with the dates as parameters', () => {
        const sql = periodSql(day, 'due', T);
        assert.match(text(sql), /'1-overdue'.*'2-today'.*'3-next7'.*'4-later'/);
        assert.deepEqual(sql.values, [T, T, '2026-12-15']);
    });
    it('adds calendar days across months and years', () => {
        assert.equal(addDays('2026-12-28', 7), '2027-01-04');
        assert.equal(addDays('2028-02-27', 2), '2028-02-29');
    });
});

describe('measureSql', () => {
    it('wraps the expression in the function', () => {
        assert.equal(text(measureSql('avg', Prisma.raw('[t].[m0]'))), 'AVG([t].[m0])');
        assert.equal(text(measureSql('max', Prisma.raw('[t].[m0]'))), 'MAX([t].[m0])');
    });
});

describe('periodLabel', () => {
    it('reads each period', () => {
        assert.equal(periodLabel('2026-12-08', 'day'), '08-Dec-2026');
        assert.equal(periodLabel('2026-12-07', 'week'), 'Week of 07-Dec-2026');
        assert.equal(periodLabel('2026-12', 'month'), 'Dec 2026');
        assert.equal(periodLabel('2026-Q4', 'quarter'), 'Q4 2026');
        assert.equal(periodLabel('2026', 'year'), '2026');
        assert.equal(periodLabel('', 'month'), '');
        assert.equal(periodLabel('odd', 'month'), 'odd');
        assert.equal(periodLabel('1-overdue', 'due'), 'Overdue');
        assert.equal(periodLabel('3-next7', 'due'), 'Next 7 days');
    });
});
