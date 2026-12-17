import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findIssuer, formatCompanyAddress, toIssuerDetails, withOneDefault, type BankAccountDto, type CompanyDto } from './company.service.js';
import { saveCompanySchema, templateCompaniesSchema } from './company.validator.js';

const account = (overrides: Partial<BankAccountDto> = {}): BankAccountDto => ({
    id: 'a1',
    accountName: 'Nandini Infosystems',
    bankName: 'HDFC Bank',
    accountNo: '50200012345678',
    ifscCode: 'HDFC0001234',
    typeOfAccount: 'Current Account',
    bankAddress: '',
    upiId: '',
    swiftCode: '',
    isDefault: false,
    isActive: true,
    ...overrides,
});

const company = (overrides: Partial<CompanyDto> = {}): CompanyDto => ({
    id: 'c1',
    kind: 'principal',
    companyName: 'Nandini Infosystems',
    gstNumber: '',
    pan: '',
    phone: '',
    email: '',
    website: '',
    address: '',
    city: '',
    state: '',
    postalCode: '',
    numberCode: '',
    logoAssetKey: '',
    sealAssetKey: '',
    brandColor: '',
    quotationPdfTemplateIds: [],
    isActive: true,
    sortOrder: 10,
    bankAccounts: [],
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
        const details = toIssuerDetails(company({ gstNumber: '06AAACN1234A1Z5', city: 'Gurugram', state: 'Haryana' }));
        assert.equal(details.gstNumber, '06AAACN1234A1Z5');
        assert.equal(details.address, 'Gurugram\nHaryana');
    });

    it('prints only the active bank accounts, in order', () => {
        const details = toIssuerDetails(company({ bankAccounts: [account({ id: 'a1' }), account({ id: 'a2', isActive: false }), account({ id: 'a3', isDefault: true })] }));
        assert.deepEqual(
            details.bankAccounts.map((a) => a.id),
            ['a1', 'a3'],
        );
    });
});

describe('withOneDefault', () => {
    const flags = (list: { isDefault: boolean }[]) => list.map((a) => a.isDefault);

    it('keeps the first active account marked default and clears the rest', () => {
        assert.deepEqual(flags(withOneDefault([{ isDefault: false, isActive: true }, { isDefault: true, isActive: true }, { isDefault: true, isActive: true }])), [false, true, false]);
    });

    it('makes the first active account the default when none is marked, or the marked one is inactive', () => {
        assert.deepEqual(flags(withOneDefault([{ isDefault: true, isActive: false }, { isDefault: false, isActive: true }])), [false, true]);
        assert.deepEqual(flags(withOneDefault([{ isDefault: false, isActive: true }, { isDefault: false, isActive: true }])), [true, false]);
    });

    it('has no default when no account is active', () => {
        assert.deepEqual(flags(withOneDefault([{ isDefault: true, isActive: false }])), [false]);
        assert.deepEqual(withOneDefault([]), []);
    });
});

describe('saveCompanySchema', () => {
    it('needs a name and turns blanks into undefined', () => {
        const parsed = saveCompanySchema.parse({ companyName: ' Nandini Infosystems ', gstNumber: '', pan: null, website: ' ' });
        assert.equal(parsed.companyName, 'Nandini Infosystems');
        assert.equal(parsed.gstNumber, undefined);
        assert.equal(parsed.pan, undefined);
        assert.equal(parsed.website, undefined);
        assert.equal(saveCompanySchema.safeParse({ companyName: '' }).success, false);
    });


    it('checks GST Number, PAN, PIN code and website and uppercases the tax ids', () => {
        const parsed = saveCompanySchema.parse({ companyName: 'A', gstNumber: '06aaacn1234a1zb', pan: 'aaacn1234a', postalCode: '122001', website: 'www.nandini.in' });
        assert.equal(parsed.gstNumber, '06AAACN1234A1ZB');
        assert.equal(parsed.pan, 'AAACN1234A');
        for (const bad of [{ gstNumber: '123' }, { gstNumber: '06AAACN1234A1Z5' }, { pan: 'ABC' }, { postalCode: '12345' }, { website: 'not a site' }]) {
            assert.equal(saveCompanySchema.safeParse({ companyName: 'A', ...bad }).success, false, JSON.stringify(bad));
        }
    });
});

describe('templateCompaniesSchema (CRM-358)', () => {
    it('takes a list of company ids, empty included', () => {
        assert.deepEqual(templateCompaniesSchema.parse({ companyIds: [' c1 ', 'c2'] }).companyIds, ['c1', 'c2']);
        assert.deepEqual(templateCompaniesSchema.parse({ companyIds: [] }).companyIds, []);
        assert.equal(templateCompaniesSchema.safeParse({ companyIds: [''] }).success, false);
        assert.equal(templateCompaniesSchema.safeParse({}).success, false);
    });
});

describe('bank accounts in saveCompanySchema', () => {
    const base = { accountName: 'Nandini Infosystems', bankName: 'HDFC Bank', accountNo: '50200012345678', ifscCode: 'HDFC0001234', bankAddress: 'Sector 14 Branch, Gurugram' };

    it('needs Account Name, Bank Name, Account No, IFSC Code and Bank Address; the rest are optional', () => {
        const parsed = saveCompanySchema.parse({ companyName: 'A', bankAccounts: [{ ...base, ifscCode: 'hdfc0001234', upiId: 'Nandini@HDFCBank', swiftCode: 'hdfcinbbxxx', typeOfAccount: ' ' }] });
        const [first] = parsed.bankAccounts ?? [];
        assert.equal(first.ifscCode, 'HDFC0001234');
        assert.equal(first.upiId, 'nandini@hdfcbank');
        assert.equal(first.swiftCode, 'HDFCINBBXXX');
        assert.equal(first.bankAddress, 'Sector 14 Branch, Gurugram');
        assert.equal(first.typeOfAccount, undefined);
        assert.equal(first.isActive, true);
        assert.equal(first.isDefault, false);
        for (const key of ['accountName', 'bankName', 'accountNo', 'ifscCode', 'bankAddress'] as const) {
            assert.equal(saveCompanySchema.safeParse({ companyName: 'A', bankAccounts: [{ ...base, [key]: '' }] }).success, false, key);
        }
    });

    it('checks the account number, IFSC, UPI ID and SWIFT code', () => {
        for (const bad of [{ accountNo: '12 34 56' }, { accountNo: '123' }, { ifscCode: 'HDFC123' }, { upiId: 'nandini' }, { swiftCode: 'HDFC' }]) {
            assert.equal(saveCompanySchema.safeParse({ companyName: 'A', bankAccounts: [{ ...base, ...bad }] }).success, false, JSON.stringify(bad));
        }
    });

    it('rejects the same account twice', () => {
        assert.equal(saveCompanySchema.safeParse({ companyName: 'A', bankAccounts: [base, { ...base }] }).success, false);
    });

    it('leaves the accounts alone when the list is omitted', () => {
        assert.equal(saveCompanySchema.parse({ companyName: 'A' }).bankAccounts, undefined);
    });
});
