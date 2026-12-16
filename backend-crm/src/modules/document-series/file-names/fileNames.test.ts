import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    buildFileName,
    defaultFileNameFormat,
    defaultFileNameSettings,
    FILE_NAME_DOCUMENT_INFO,
    FILE_NAME_DOCUMENTS,
    FILE_NAME_MAX_LENGTH,
    FILE_NAME_TOKENS,
    fileNamePatternIssues,
    type FileNameDocument,
} from './fileNames.js';

/** The names files had before File names existed (`<number>_<who>`, recordContext.recordFileBaseName). */
function originalName(number: string, who: string, fallback: string): string {
    const slug = who
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60)
        .replace(/-+$/g, '');
    return [number.replace(/[^A-Za-z0-9_-]+/g, '-'), slug].filter(Boolean).join('_') || fallback;
}

describe('document file names (CRM-572)', () => {
    it('the defaults give every document the name it had before', () => {
        const cases: [string, string][] = [
            ['NIPL/Q/26-27/0008', 'Acme Traders Pvt. Ltd.'],
            ['', 'Acme Traders'],
            ['QT-0042', ''],
            ['', ''],
            ['NIPL/Q/26-27/0008-R2', 'Société Générale & Co. (India) Private Limited — Mumbai branch office, Andheri East'],
        ];
        for (const document of FILE_NAME_DOCUMENTS) {
            const info = FILE_NAME_DOCUMENT_INFO[document];
            const whoToken = info.defaultPattern.includes('{organization}') ? 'organization' : info.defaultPattern.includes('{contact}') ? 'contact' : 'customer';
            for (const [number, who] of cases) {
                assert.equal(buildFileName(document, defaultFileNameFormat(document), { number, [whoToken]: who }), originalName(number, who, info.fallback), `${document} ${number} ${who}`);
            }
        }
    });

    it('leaves out an empty field with the separators around it', () => {
        const format = { pattern: '{number} - {customer} - {date}', style: 'asTyped' as const };
        assert.equal(buildFileName('QUOTATION', format, { number: 'Q-1', date: '16-Dec-2026' }), 'Q-1 - 16-Dec-2026');
        assert.equal(buildFileName('QUOTATION', format, { customer: 'Acme', date: '16-Dec-2026' }), 'Acme - 16-Dec-2026');
        assert.equal(buildFileName('QUOTATION', { pattern: '{baseNumber}_{revision}', style: 'slug' }, { baseNumber: 'Q-1' }), 'Q-1');
        assert.equal(buildFileName('QUOTATION', { pattern: '{baseNumber}_{revision}', style: 'slug' }, { baseNumber: 'Q-1', revision: 'R2' }), 'Q-1_R2');
    });

    it('writes names as typed or as lowercase-with-hyphens; codes stay letters, digits and hyphens', () => {
        const values = { number: 'NIPL/Q/26-27/0008', customer: 'Acme: Traders / "India"', date: '16 Dec 2026' };
        assert.equal(buildFileName('QUOTATION', { pattern: '{customer} {number} {date}', style: 'asTyped' }, values), 'Acme- Traders - -India- NIPL-Q-26-27-0008 16-Dec-2026');
        assert.equal(buildFileName('QUOTATION', { pattern: '{customer} {number} {date}', style: 'slug' }, values), 'acme-traders-india NIPL-Q-26-27-0008 16-Dec-2026');
    });

    it('is never empty, a path, a hidden file or a reserved device name, and is capped', () => {
        assert.equal(buildFileName('CONTRACT', { pattern: '{title}', style: 'asTyped' }, {}), 'contract');
        assert.equal(buildFileName('CONTRACT', { pattern: '{title}', style: 'asTyped' }, { title: '../../etc/passwd' }), 'etc-passwd');
        assert.equal(buildFileName('CONTRACT', { pattern: '{title}', style: 'asTyped' }, { title: '..hidden' }), 'hidden');
        assert.equal(buildFileName('CONTRACT', { pattern: '{title}', style: 'asTyped' }, { title: 'CON' }), 'CON_');
        const long = buildFileName('CONTRACT', { pattern: '{title}-{customer}-{contact}-{organization}', style: 'asTyped' }, { title: 'x'.repeat(80), customer: 'y'.repeat(80), contact: 'z'.repeat(80), organization: 'w'.repeat(80) });
        assert.ok(long.length <= FILE_NAME_MAX_LENGTH, `${long.length}`);
        assert.equal(buildFileName('CONTACT', { pattern: '{contact}', style: 'asTyped' }, { contact: '😀'.repeat(200) }), '😀'.repeat(60));
    });

    it('checks patterns: known fields of the document, legal characters, balanced braces, at least one field', () => {
        assert.deepEqual(fileNamePatternIssues('QUOTATION', '{number}_{customer}'), []);
        assert.deepEqual(fileNamePatternIssues('QUOTATION', '  '), ['Enter a file name pattern.']);
        assert.match(fileNamePatternIssues('LEAD', '{number}_{revision}').join(' '), /\{revision\} is not a field of lead files/);
        assert.match(fileNamePatternIssues('QUOTATION', '{number}/{customer}').join(' '), /can't contain \//);
        assert.match(fileNamePatternIssues('QUOTATION', '{number}_{customer').join(' '), /matching \}/);
        assert.match(fileNamePatternIssues('QUOTATION', 'Quotation').join(' '), /at least one field/);
    });

    it('every document offers the number, its default fields and the common fields, all known tokens', () => {
        const settings = defaultFileNameSettings();
        for (const document of FILE_NAME_DOCUMENTS as readonly FileNameDocument[]) {
            const tokens = FILE_NAME_DOCUMENT_INFO[document].fields.map((f) => f.token);
            assert.equal(new Set(tokens).size, tokens.length, `${document} lists a field twice`);
            for (const t of ['number', 'owner', 'document', 'template', 'date', 'fy'] as const) assert.ok(tokens.includes(t), `${document} lacks ${t}`);
            for (const t of tokens) assert.ok((FILE_NAME_TOKENS as readonly string[]).includes(t));
            assert.deepEqual(fileNamePatternIssues(document, settings[document].pattern), [], document);
        }
    });
});
