import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findIssuer, formatCompanyAddress, toIssuerDetails, type CompanyDto } from './company.service.js';
import { saveCompanySchema } from './company.validator.js';

const company = (overrides: Partial<CompanyDto> = {}): CompanyDto => ({
    id: 'c1',
    kind: 'principal',
    companyName: 'Nandini Infosystems',
    gstin: '',
    pan: '',
    phone: '',
    email: '',
    website: '',
    address: '',
    city: '',
    state: '',
    postalCode: '',
    isActive: true,
    sortOrder: 10,
    updatedBy: null,
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
});

describe('formatCompanyAddress', () => {
    it('prints street, "City - PIN" and State on their own lines', () => {
        const value = formatCompanyAddress(company({ address: '12 MG Road\nSector 14', city: 'Gurugram', postalCode: '122001', state: 'Haryana' }));
        assert.equal(value, '12 MG Road\nSector 14\nGurugram - 122001\nHaryana');
    });

    it('drops blank parts', () => {
        assert.equal(formatCompanyAddress(company({ city: 'Surat' })), 'Surat');
        assert.equal(formatCompanyAddress(company({ postalCode: '395002', state: 'Gujarat' })), '395002\nGujarat');
        assert.equal(formatCompanyAddress(company()), '');
    });
});

describe('findIssuer', () => {
    const list = [company(), company({ id: 'c2', kind: 'branch', companyName: 'Nandini Infosys Pvt. Ltd.' })];

    it('matches the Issuing Company by name, ignoring case and spaces around it', () => {
        assert.equal(findIssuer(list, ' nandini infosys pvt. ltd. ')?.id, 'c2');
        assert.equal(findIssuer(list, 'Nandini Infosystems')?.id, 'c1');
    });

    it('is null for a blank or unknown company', () => {
        assert.equal(findIssuer(list, ''), null);
        assert.equal(findIssuer(list, null), null);
        assert.equal(findIssuer(list, 'Someone Else Ltd'), null);
    });

    it('gives the details a PDF prints', () => {
        const details = toIssuerDetails(company({ gstin: '06AAACN1234A1Z5', city: 'Gurugram', state: 'Haryana' }));
        assert.equal(details.gstin, '06AAACN1234A1Z5');
        assert.equal(details.address, 'Gurugram\nHaryana');
    });
});

describe('saveCompanySchema', () => {
    it('needs a name and turns blanks into undefined', () => {
        const parsed = saveCompanySchema.parse({ companyName: ' Nandini Infosystems ', gstin: '', pan: null, website: ' ' });
        assert.equal(parsed.companyName, 'Nandini Infosystems');
        assert.equal(parsed.gstin, undefined);
        assert.equal(parsed.pan, undefined);
        assert.equal(parsed.website, undefined);
        assert.equal(saveCompanySchema.safeParse({ companyName: '' }).success, false);
    });

    it('checks GSTIN, PAN, PIN code and website and uppercases the tax ids', () => {
        const parsed = saveCompanySchema.parse({ companyName: 'A', gstin: '06aaacn1234a1z5', pan: 'aaacn1234a', postalCode: '122001', website: 'www.nandini.in' });
        assert.equal(parsed.gstin, '06AAACN1234A1Z5');
        assert.equal(parsed.pan, 'AAACN1234A');
        for (const bad of [{ gstin: '123' }, { pan: 'ABC' }, { postalCode: '12345' }, { website: 'not a site' }]) {
            assert.equal(saveCompanySchema.safeParse({ companyName: 'A', ...bad }).success, false, JSON.stringify(bad));
        }
    });
});
