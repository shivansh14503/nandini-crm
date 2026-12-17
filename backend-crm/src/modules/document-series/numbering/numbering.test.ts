import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    buildNumber,
    calendarDayOf,
    counterKey,
    dayKey,
    formatInForce,
    dayOfYear,
    financialYearOf,
    formatFinancialYear,
    isoWeek,
    legacyCounterKey,
    legacyFormat,
    longestModuleNumber,
    lookAlikeModules,
    nextNumber,
    nextResetDay,
    parentBasedSubOpportunityCode,
    parsePattern,
    periodKey,
    parseDayKey,
    seriesCounterKey,
    seriesIssues,
    shownModulesOf,
    suggestedPattern,
    type CalendarDay,
    type NumberingSettings,
    type SeriesFormat,
} from './numbering.js';

const IST = 'Asia/Kolkata';
const nipl: NumberingSettings = { companyCode: 'NIPL', fyStartMonth: 4, fyFormat: 'YY-YY' };
const dec17: CalendarDay = { year: 2026, month: 12, day: 17 };
const series = (pattern: string, extra: Partial<SeriesFormat> = {}): SeriesFormat => ({ pattern, resetPeriod: 'financialYear', startingNumber: 1, allCaps: true, perCompany: false, ...extra });
const build = (pattern: string, value: number, day = dec17, settings = nipl, extra: Partial<SeriesFormat> = {}, parent?: string, company?: string) => {
    const parsed = parsePattern(pattern);
    assert.deepEqual(parsed.issues, []);
    return buildNumber(parsed.parts, series(pattern, extra), settings, day, value, { parent, company });
};
const issuesOf = (pattern: string, extra: Partial<SeriesFormat> = {}, settings = nipl, module: Parameters<typeof seriesIssues>[0] = 'quotation') =>
    seriesIssues(module, series(pattern, extra), { settings, parentLength: 12 });

describe('calendar', () => {
    it('reads the day on the business timezone clock', () => {
        // 18:45 UTC on 31 Mar is already 1 Apr in India.
        assert.deepEqual(calendarDayOf(new Date('2027-03-31T18:45:00Z'), IST), { year: 2027, month: 4, day: 1 });
        assert.deepEqual(calendarDayOf(new Date('2027-03-31T18:00:00Z'), IST), { year: 2027, month: 3, day: 31 });
    });

    it('finds the financial year (April start by default)', () => {
        assert.deepEqual(financialYearOf(dec17, nipl), { startYear: 2026, label: '26-27' });
        assert.deepEqual(financialYearOf({ year: 2027, month: 3, day: 31 }, nipl), { startYear: 2026, label: '26-27' });
        assert.deepEqual(financialYearOf({ year: 2027, month: 4, day: 1 }, nipl), { startYear: 2027, label: '27-28' });
    });

    it('writes every financial year format, and one year for a January start', () => {
        assert.equal(formatFinancialYear(2026, 4, 'YY-YY'), '26-27');
        assert.equal(formatFinancialYear(2026, 4, 'YYYY-YY'), '2026-27');
        assert.equal(formatFinancialYear(2026, 4, 'YYYY-YYYY'), '2026-2027');
        assert.equal(formatFinancialYear(2026, 4, 'YYYY'), '2026');
        assert.equal(formatFinancialYear(2026, 4, 'YY'), '26');
        assert.equal(formatFinancialYear(2099, 4, 'YY-YY'), '99-00');
        assert.equal(formatFinancialYear(2026, 1, 'YY-YY'), '26');
        assert.equal(formatFinancialYear(2026, 1, 'YYYY-YYYY'), '2026');
    });

    it('counts ISO weeks and days of the year', () => {
        assert.equal(isoWeek({ year: 2026, month: 12, day: 17 }), 51);
        assert.equal(isoWeek({ year: 2027, month: 1, day: 1 }), 53); // Friday: still the last week of 2026
        assert.equal(isoWeek({ year: 2026, month: 1, day: 1 }), 1); // Thursday
        assert.equal(isoWeek({ year: 2024, month: 12, day: 30 }), 1); // Monday of 2025's first week
        assert.equal(dayOfYear({ year: 2026, month: 1, day: 1 }), 1);
        assert.equal(dayOfYear(dec17), 351);
        assert.equal(dayOfYear({ year: 2024, month: 12, day: 31 }), 366);
    });
});

describe('building numbers', () => {
    it("gives today's numbers from the migrated pattern", () => {
        assert.equal(build('{company}/L/{fy}/{seq:4}', 1004), 'NIPL/L/26-27/1004');
        assert.equal(build('{company}-Q-{fy}-{seq:4}-X', 8), 'NIPL-Q-26-27-0008-X');
        // A quotation writes its issuing company's code; a company without one leaves it out.
        assert.equal(build('{company}/Q/{fy}/{seq:4}', 8, dec17, nipl, {}, undefined, 'NIDL'), 'NIDL/Q/26-27/0008');
        assert.equal(build('{company}/Q/{fy}/{seq:4}', 8, dec17, nipl, {}, undefined, ''), '/Q/26-27/0008');
        assert.equal(build('LD-{seq:4}', 13, dec17, nipl, legacyFormat('lead')), 'LD-0013');
    });

    it('writes the date in any format', () => {
        assert.equal(build('Q-{date:YYMMDD}-{seq:3}', 8), 'Q-261217-008');
        assert.equal(build('{date:DDMMYYYY}{seq:2}', 5), '1712202605');
        assert.equal(build('{date:DD-MM-YYYY}/{seq:1}', 5), '17-12-2026/5');
        assert.equal(build('{date:YYYY.MM.DD}_{seq:1}', 5), '2026.12.17_5');
        assert.equal(build('INV/{fy:YYYY-YY}/{date:MMM}/{seq:5}', 8), 'INV/2026-27/DEC/00008');
        assert.equal(build('{date:D}-{date:M}-{seq:1}', 1, { year: 2027, month: 3, day: 5 }), '5-3-1');
    });

    it('keeps Mmm and typed letters as typed unless All capitals is on', () => {
        assert.equal(build('inv-{date:Mmm}-{seq:2}', 1, dec17, nipl, { allCaps: false }), 'inv-Dec-01');
        assert.equal(build('inv-{date:Mmm}-{seq:2}', 1, dec17, nipl, { allCaps: true }), 'INV-DEC-01');
    });

    it('writes financial year ends, quarters, weeks and days of year', () => {
        assert.equal(build('FY{fyEnd:YY}-{seq:1}', 1), 'FY27-1');
        assert.equal(build('FY{fyEnd:YYYY}-{seq:1}', 1), 'FY2027-1');
        assert.equal(build('{quarter}{fq}-{seq:1}', 1), 'Q4Q3-1');
        assert.equal(build('{fq}-{seq:1}', 1, { year: 2026, month: 4, day: 1 }), 'Q1-1');
        assert.equal(build('W{week}-{seq:1}', 1), 'W51-1');
        assert.equal(build('{date:YY}{doy}-{seq:1}', 1, { year: 2026, month: 1, day: 9 }), '26009-1');
    });

    it('lets a running number outgrow its digits', () => {
        assert.equal(build('Q{seq:3}', 1000), 'Q1000');
    });

    it('writes the parent number for sub-opportunities', () => {
        assert.equal(build('{parent}/S{seq:2}', 3, dec17, nipl, {}, 'OPP-0042'), 'OPP-0042/S03');
    });
});

describe('parsing patterns', () => {
    it('reads blocks case-insensitively and takes defaults', () => {
        assert.deepEqual(parsePattern('{SEQ}').parts, [{ kind: 'seq', digits: 4 }]);
        assert.deepEqual(parsePattern('{fy}').parts, [{ kind: 'fy', format: null }]);
        assert.deepEqual(parsePattern('{fyEnd}').parts, [{ kind: 'fyEnd', format: 'YY' }]);
    });

    it('names what is wrong', () => {
        assert.match(parsePattern('{date:DDMMQQ}{seq}').issues[0], /unknown part "QQ"/);
        assert.match(parsePattern('{date}{seq}').issues[0], /Give \{date\} a format/);
        assert.match(parsePattern('{seq:9}').issues[0], /1 to 8 digits/);
        assert.match(parsePattern('{fy:YYY}{seq}').issues[0], /not a financial year format/);
        assert.match(parsePattern('{branch}{seq}').issues[0], /not a block/);
        assert.match(parsePattern('Q {seq}').issues[0], /no spaces/);
        assert.match(parsePattern('Q{seq').issues[0], /closing \}/);
        assert.match(parsePattern('{quarter:x}{seq}').issues[0], /takes no format/);
    });
});

describe('series checks', () => {
    it('accepts the suggested patterns', () => {
        assert.deepEqual(issuesOf(suggestedPattern('quotation', true)), []);
        assert.deepEqual(issuesOf(suggestedPattern('quotation', false), {}, { ...nipl, companyCode: '' }), []);
    });

    it('needs exactly one running number', () => {
        assert.match(issuesOf('Q-{fy}')[0], /Add the running number/);
        assert.match(issuesOf('Q-{fy}-{seq}-{seq}')[0], /only once/);
    });

    it('refuses {company} without a company code and {parent} outside sub-opportunities', () => {
        assert.match(issuesOf('{company}/{fy}/{seq}', {}, { ...nipl, companyCode: '' })[0], /principal company a Number code/);
        assert.match(issuesOf('{parent}-{seq}', { resetPeriod: 'never' })[0], /only be used by sub-opportunities/);
        assert.deepEqual(issuesOf('{parent}-{seq}', { resetPeriod: 'never' }, nipl, 'subOpportunity'), []);
    });

    it('counts per issuing company only for quotations whose pattern holds {company}', () => {
        assert.deepEqual(issuesOf('{company}/Q/{fy}/{seq}', { perCompany: true }), []);
        assert.match(issuesOf('Q/{fy}/{seq}', { perCompany: true })[0], /Add \{company\}/);
        assert.match(issuesOf('{company}/L/{fy}/{seq}', { perCompany: true }, nipl, 'lead')[0], /Only quotations/);
    });

    it('needs the number to show the period it restarts in', () => {
        assert.deepEqual(issuesOf('Q-{seq}', { resetPeriod: 'never' }), []);
        assert.match(issuesOf('Q-{seq}')[0], /every financial year/);
        assert.match(issuesOf('Q-{date:YYYY}-{seq}')[0], /every financial year/); // a calendar year spans two financial years
        assert.deepEqual(issuesOf('Q-{date:MMYY}-{seq}'), []); // month + year pins the financial year
        assert.deepEqual(issuesOf('Q-{date:YYYY}-{seq}', {}, { ...nipl, fyStartMonth: 1 }), []);

        assert.match(issuesOf('Q-{fy}-{seq}', { resetPeriod: 'year' })[0], /every calendar year/);
        assert.deepEqual(issuesOf('Q-{fy}-{date:MM}-{seq}', { resetPeriod: 'year' }), []); // FY + month pins the year

        assert.match(issuesOf('Q-{date:MM}-{seq}', { resetPeriod: 'month' })[0], /month and the year/);
        assert.deepEqual(issuesOf('Q-{date:MMMYY}-{seq}', { resetPeriod: 'month' }), []);

        assert.match(issuesOf('Q-{date:MMYY}-{seq}', { resetPeriod: 'day' })[0], /full date/);
        assert.deepEqual(issuesOf('Q-{date:YYMMDD}-{seq}', { resetPeriod: 'day' }), []);
        assert.deepEqual(issuesOf('Q-{date:YY}{doy}-{seq}', { resetPeriod: 'day' }), []);

        assert.match(issuesOf('Q-{quarter}-{seq}', { resetPeriod: 'quarter' })[0], /quarter/);
        assert.deepEqual(issuesOf('Q-{date:YY}{quarter}-{seq}', { resetPeriod: 'quarter' }), []);
        assert.deepEqual(issuesOf('Q-{fy}{fq}-{seq}', { resetPeriod: 'quarter' }), []); // April start: quarters line up
        assert.match(issuesOf('Q-{fy}{fq}-{seq}', { resetPeriod: 'quarter' }, { ...nipl, fyStartMonth: 2 })[0], /quarter/);
    });

    it('keeps numbers within 50 characters', () => {
        const long = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ-ABCDEFGHIJ-{fy:YYYY-YYYY}/{seq}';
        assert.match(issuesOf(long)[0], /longest number would be 56 characters/);
        assert.match(issuesOf('{parent}-ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJ-{seq}', { resetPeriod: 'never' }, nipl, 'subOpportunity')[0], /longest number/);
    });

    it('checks the starting number', () => {
        assert.match(issuesOf('Q{fy}{seq}', { startingNumber: 0 })[0], /starting number/);
    });

    it('measures the longest number of a module', () => {
        assert.equal(longestModuleNumber('opportunity', undefined, nipl), 'OPP-'.length + 8);
        // `{company}` counts the longest Number code a company can have (10), not today's.
        assert.equal(longestModuleNumber('opportunity', series('{company}/OP/{fy}/{seq}'), nipl), 10 + 1 + 2 + 1 + 5 + 1 + 8);
    });

    it('finds modules whose patterns look alike', () => {
        const alike = lookAlikeModules([
            { module: 'lead', pattern: 'X/{fy}/{seq}' },
            { module: 'contact', pattern: 'x/{FY}/{seq}' },
            { module: 'quotation', pattern: 'Q/{fy}/{seq}' },
        ]);
        assert.deepEqual(alike.get('lead'), ['contact']);
        assert.equal(alike.has('quotation'), false);
    });
});

describe('counters and resets', () => {
    it("keeps today's financial year keys and gives each period its own counter", () => {
        assert.equal(counterKey('lead', 'financialYear', dec17, 4), 'LD@2026');
        assert.equal(counterKey('lead', 'financialYear', { year: 2027, month: 3, day: 31 }, 4), 'LD@2026');
        assert.equal(counterKey('subOpportunity', 'never', dec17, 4), 'SOPP@ALL');
        assert.equal(counterKey('quotation', 'year', dec17, 4), 'QT@Y2026');
        assert.equal(counterKey('quotation', 'quarter', dec17, 4), 'QT@2026Q4');
        assert.equal(counterKey('quotation', 'month', dec17, 4), 'QT@2026-12');
        assert.equal(counterKey('developmentProject', 'day', dec17, 4), 'DP@2026-12-17');
        assert.equal(legacyCounterKey('lead'), 'LD');
        assert.equal(periodKey('financialYear', { year: 2026, month: 1, day: 5 }, 1), '2026');
    });

    it('gives each issuing company its own counter when a quotation series counts per company', () => {
        const perCompany = { resetPeriod: 'financialYear' as const, perCompany: true };
        assert.equal(seriesCounterKey('quotation', perCompany, dec17, nipl, { company: 'nidl' }), 'QT@2026@NIDL');
        assert.equal(seriesCounterKey('quotation', perCompany, dec17, nipl), 'QT@2026@NIPL'); // no issuer: the principal's
        assert.equal(seriesCounterKey('quotation', perCompany, dec17, nipl, { company: '' }), 'QT@2026'); // no code: shared
        assert.equal(seriesCounterKey('quotation', { ...perCompany, perCompany: false }, dec17, nipl, { company: 'NIDL' }), 'QT@2026');
    });

    it('switches to a scheduled change on its applies-from day', () => {
        const current = series('Q/{fy}/{seq}');
        const scheduled = { ...series('Q/{date:YYMM}/{seq}', { resetPeriod: 'month' }), appliesFrom: '2027-04-01' };
        assert.equal(formatInForce(current, scheduled, { year: 2027, month: 3, day: 31 }), current);
        assert.equal(formatInForce(current, scheduled, { year: 2027, month: 4, day: 1 }), scheduled);
        assert.equal(formatInForce(current, null, dec17), current);
        assert.equal(dayKey({ year: 2027, month: 4, day: 1 }), '2027-04-01');
        assert.deepEqual(parseDayKey('2027-04-01'), { year: 2027, month: 4, day: 1 });
        assert.equal(parseDayKey('2027-02-30'), null);
        assert.equal(parseDayKey('1-4-2027'), null);
    });

    it('finds the first day of the next period', () => {
        assert.equal(nextResetDay('never', dec17, 4), null);
        assert.deepEqual(nextResetDay('day', { year: 2026, month: 12, day: 31 }, 4), { year: 2027, month: 1, day: 1 });
        assert.deepEqual(nextResetDay('month', dec17, 4), { year: 2027, month: 1, day: 1 });
        assert.deepEqual(nextResetDay('month', { year: 2026, month: 2, day: 10 }, 4), { year: 2026, month: 3, day: 1 });
        assert.deepEqual(nextResetDay('quarter', dec17, 4), { year: 2027, month: 1, day: 1 });
        assert.deepEqual(nextResetDay('quarter', { year: 2026, month: 5, day: 3 }, 4), { year: 2026, month: 7, day: 1 });
        assert.deepEqual(nextResetDay('year', dec17, 4), { year: 2027, month: 1, day: 1 });
        assert.deepEqual(nextResetDay('financialYear', dec17, 4), { year: 2027, month: 4, day: 1 });
        assert.deepEqual(nextResetDay('financialYear', { year: 2026, month: 5, day: 1 }, 4), { year: 2027, month: 4, day: 1 });
    });

    it('hands out the next number, never below the starting number', () => {
        assert.equal(nextNumber(0, 1), 1);
        assert.equal(nextNumber(41, 1), 42);
        assert.equal(nextNumber(5, 1000), 1000);
    });
});

describe('sub-opportunities and shown numbers', () => {
    it('numbers a sub-opportunity without a series after its parent', () => {
        assert.equal(parentBasedSubOpportunityCode('OPP-0042', 1), 'OPP-0042-S1');
    });

    it('shows sub-opportunity numbers while opportunity numbers show', () => {
        assert.deepEqual([...shownModulesOf(['opportunity', 'nope'])].sort(), ['opportunity', 'subOpportunity']);
    });
});
