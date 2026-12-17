import { logger } from '../../config/logger.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { Company as CompanyRecord, Prisma } from '../../generated/prisma/client.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import { CACHE_KEYS, cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { resolveSubdivision } from '../cities/addressPlaces.js';
import { changeOptionValue, invalidateFormConfigCaches } from '../form-configs/formConfig.service.js';
import { ISSUING_COMPANY_CATEGORY_KEY, type CrmModuleKey } from '../form-configs/formConfig.defaults.js';
import { acquireLocks, runInTransaction } from '../shared/transactions.js';
import { companyStatusSchema, saveCompanySchema, templateCompaniesSchema, type BankAccountInput, type SaveCompanyInput } from './company.validator.js';
import { companySettingsService } from './companySettings.service.js';

/**
 * Our companies (Admin › Company Details, Jira CRM-195): exactly one principal company (the head office) and any
 * number of branch companies. Each company is an option of the quotation's Issuing Company dropdown (quote_company),
 * matched by name: adding a company adds the option, renaming it renames the option (quotations follow, like a
 * Dropdown Manager rename), deactivating a branch hides the option. Those options are system options, so the Dropdown
 * Manager can't rename or delete them out from under a company. The principal company is the dropdown's default and
 * its State is the Company State that decides GST (CompanySettings.companyState).
 */

export type CompanyKind = 'principal' | 'branch';

const LOCK_KEY = 'companies';
/** `cache:lookups:companies`: every company row, JSON, guarded, 1 h (quotation PDFs read it). */
export const COMPANIES_CACHE_KEY = CACHE_KEYS.lookups('companies');
const CACHE_TTL_SECONDS = 3600;

type Db = TransactionClient | typeof prisma;

/** A company row with its bank accounts in order and its Quotation PDF template links. */
const WITH_ACCOUNTS = {
    bankAccounts: { orderBy: [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }] },
    pdfTemplates: { select: { templateId: true } },
} satisfies Prisma.CompanyInclude;
type Company = Prisma.CompanyGetPayload<{ include: typeof WITH_ACCOUNTS }>;
type BankAccountRow = Company['bankAccounts'][number];

/** One of a company's bank accounts (Jira CRM-350; `CompanyBankAccount` in frontend-crm companySettings.types.ts). Blank fields are ''. */
export interface BankAccountDto {
    id: string;
    accountName: string;
    bankName: string;
    accountNo: string;
    ifscCode: string;
    typeOfAccount: string;
    bankAddress: string;
    upiId: string;
    swiftCode: string;
    /** Exactly one active account is the default while the company has any active account. */
    isDefault: boolean;
    isActive: boolean;
}

/** GET /api/company-settings/companies (`Company` in frontend-crm/src/types/companySettings.types.ts). */
export interface CompanyDto {
    id: string;
    kind: CompanyKind;
    companyName: string;
    gstNumber: string;
    pan: string;
    phone: string;
    email: string;
    website: string;
    address: string;
    city: string;
    /** The principal company's State is the Company State (GST). */
    state: string;
    postalCode: string;
    /** The code `{company}` writes in document numbers (CRM-602); '' = none. */
    numberCode: string;
    /** Branding its PDFs print with (CRM-417): PDF image keys and a hex colour; '' = the template's. */
    logoAssetKey: string;
    sealAssetKey: string;
    brandColor: string;
    /** The Quotation PDF templates its quotations print with (Admin › PDF Templates, CRM-359); empty = every active one. */
    quotationPdfTemplateIds: string[];
    isActive: boolean;
    sortOrder: number;
    /** In the admin's order, inactive ones included. */
    bankAccounts: BankAccountDto[];
    updatedBy: string | null;
    updatedAt: string;
}

/** What a quotation PDF prints for the company it is issued from. */
export interface IssuerDetails {
    companyName: string;
    gstNumber: string;
    pan: string;
    phone: string;
    email: string;
    website: string;
    /** Street, then "City - PIN", then State, one per line (blank parts dropped). */
    address: string;
    state: string;
    logoAssetKey: string;
    sealAssetKey: string;
    brandColor: string;
    /** The active bank accounts in order, the default one flagged (the PDF's Bank Details block and Company Bank fields). */
    bankAccounts: BankAccountDto[];
}

const toBankAccountDto = (row: BankAccountRow): BankAccountDto => ({
    id: row.id,
    accountName: row.accountName,
    bankName: row.bankName,
    accountNo: row.accountNo,
    ifscCode: row.ifscCode ?? '',
    typeOfAccount: row.typeOfAccount ?? '',
    bankAddress: row.bankAddress ?? '',
    upiId: row.upiId ?? '',
    swiftCode: row.swiftCode ?? '',
    isDefault: row.isDefault,
    isActive: row.isActive,
});

const toDto = (row: Company): CompanyDto => ({
    id: row.id,
    kind: row.kind === 'principal' ? 'principal' : 'branch',
    companyName: row.companyName,
    gstNumber: row.gstNumber ?? '',
    pan: row.pan ?? '',
    phone: row.phone ?? '',
    email: row.email ?? '',
    website: row.website ?? '',
    address: row.address ?? '',
    city: row.city ?? '',
    state: row.state ?? '',
    postalCode: row.postalCode ?? '',
    numberCode: row.numberCode ?? '',
    logoAssetKey: row.logoAssetKey ?? '',
    sealAssetKey: row.sealAssetKey ?? '',
    brandColor: row.brandColor ?? '',
    quotationPdfTemplateIds: row.pdfTemplates.map((link) => link.templateId).sort(),
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    bankAccounts: row.bankAccounts.map(toBankAccountDto),
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt.toISOString(),
});

/** Principal first, then branches in the order they were added. */
const ORDER = [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }];

async function readAll(db: Db): Promise<CompanyDto[]> {
    const rows = await db.company.findMany({ orderBy: ORDER, include: WITH_ACCOUNTS });
    return rows.map(toDto).sort((a, b) => Number(b.kind === 'principal') - Number(a.kind === 'principal'));
}

const cachedAll = () => cacheService.getOrSetGuarded(COMPANIES_CACHE_KEY, CACHE_TTL_SECONDS, () => readAll(prisma));

/** The company address block a PDF prints: street, "City - PIN", State. Pure (unit-tested). */
export function formatCompanyAddress(company: Pick<CompanyDto, 'address' | 'city' | 'state' | 'postalCode'>): string {
    const cityLine = [company.city.trim(), company.postalCode.trim()].filter(Boolean).join(' - ');
    return [company.address.trim(), cityLine, company.state.trim()].filter(Boolean).join('\n');
}

/** The company a quotation is issued from, by its Issuing Company value (case-insensitive); null when none matches. Pure. */
export function findIssuer(companies: readonly CompanyDto[], issuingCompany: string | null | undefined): CompanyDto | null {
    const name = (issuingCompany ?? '').trim().toLowerCase();
    if (!name) return null;
    return companies.find((c) => c.companyName.trim().toLowerCase() === name) ?? null;
}

export const toIssuerDetails = (company: CompanyDto): IssuerDetails => ({
    companyName: company.companyName,
    gstNumber: company.gstNumber,
    pan: company.pan,
    phone: company.phone,
    email: company.email,
    website: company.website,
    address: formatCompanyAddress(company),
    state: company.state,
    logoAssetKey: company.logoAssetKey,
    sealAssetKey: company.sealAssetKey,
    brandColor: company.brandColor,
    bankAccounts: company.bankAccounts.filter((account) => account.isActive),
});

/**
 * The accounts as saved: one active account is the default (the first one marked, else the first active one) and an
 * inactive account never is. Pure (unit-tested).
 */
export function withOneDefault<T extends Pick<BankAccountInput, 'isDefault' | 'isActive'>>(accounts: readonly T[]): T[] {
    const marked = accounts.findIndex((a) => a.isActive && a.isDefault);
    const chosen = marked >= 0 ? marked : accounts.findIndex((a) => a.isActive);
    return accounts.map((a, index) => ({ ...a, isDefault: index === chosen }));
}

/** How an account reads in the audit log: "HDFC Bank ••••5678 (default)". */
const accountSummary = (a: Pick<BankAccountDto, 'bankName' | 'accountNo' | 'isDefault' | 'isActive'>): string =>
    `${a.bankName} ••••${a.accountNo.slice(-4)}${a.isDefault ? ' (default)' : ''}${a.isActive ? '' : ' (inactive)'}`;

const accountColumns = (a: BankAccountInput, sortOrder: number) => ({
    accountName: a.accountName,
    bankName: a.bankName,
    accountNo: a.accountNo,
    ifscCode: a.ifscCode,
    typeOfAccount: a.typeOfAccount ?? null,
    bankAddress: a.bankAddress,
    upiId: a.upiId ?? null,
    swiftCode: a.swiftCode ?? null,
    isDefault: a.isDefault,
    isActive: a.isActive,
    sortOrder,
});

/**
 * Replaces the company's accounts with `accounts`, in that order: kept ids are updated, the rest added, missing ones
 * deleted. An id that isn't one of this company's accounts adds a new account. Returns the audit change, if any.
 */
async function saveBankAccounts(tx: TransactionClient, companyId: string, before: readonly BankAccountRow[], input: readonly BankAccountInput[]) {
    const accounts = withOneDefault(input);
    const known = new Set(before.map((a) => a.id));
    const kept = new Set(accounts.map((a) => a.id).filter((id): id is string => Boolean(id && known.has(id))));
    const removed = before.filter((a) => !kept.has(a.id)).map((a) => a.id);
    if (removed.length > 0) await tx.companyBankAccount.deleteMany({ where: { companyId, id: { in: removed } } });
    for (const [index, account] of accounts.entries()) {
        const data = accountColumns(account, (index + 1) * 10);
        if (account.id && kept.has(account.id)) await tx.companyBankAccount.update({ where: { id: account.id }, data });
        else await tx.companyBankAccount.create({ data: { ...data, companyId } });
    }
    const from = before.map((a) => accountSummary(toBankAccountDto(a)));
    const to = accounts.map(accountSummary);
    const detailsChanged = accounts.some((a) => {
        const old = a.id ? before.find((b) => b.id === a.id) : undefined;
        if (!old) return false;
        const next = accountColumns(a, 0);
        return (['accountName', 'bankName', 'accountNo', 'ifscCode', 'typeOfAccount', 'bankAddress', 'upiId', 'swiftCode'] as const).some((k) => (old[k] ?? null) !== next[k]);
    });
    if (!detailsChanged && from.join('\n') === to.join('\n')) return null;
    return { bankAccounts: { from: from.join('; '), to: to.join('; ') } };
}

const loadCompany = (tx: TransactionClient, id: string): Promise<Company> => tx.company.findUniqueOrThrow({ where: { id }, include: WITH_ACCOUNTS });

/** The State as stored: an Indian state or union territory's name ('haryana' → 'Haryana'); '' when blank. */
async function resolveState(state: string | undefined): Promise<string> {
    if (!state) return '';
    const subdivision = await resolveSubdivision(state, 'IN');
    if (!subdivision) {
        const message = 'Pick an Indian state or union territory.';
        throw HttpError.badRequest(message, [{ path: ['state'], message }]);
    }
    return subdivision.subdivisionName;
}

const columns = (input: SaveCompanyInput, state: string) => ({
    companyName: input.companyName,
    gstNumber: input.gstNumber ?? null,
    pan: input.pan ?? null,
    phone: input.phone ?? null,
    email: input.email ?? null,
    website: input.website ?? null,
    address: input.address ?? null,
    city: input.city ?? null,
    state: state || null,
    postalCode: input.postalCode ?? null,
    numberCode: input.numberCode ?? null,
    logoAssetKey: input.logoAssetKey ?? null,
    sealAssetKey: input.sealAssetKey ?? null,
    brandColor: input.brandColor ?? null,
});

/** A logo or seal must be an image that was uploaded (POST …/companies/images). */
async function assertImagesExist(tx: TransactionClient, input: SaveCompanyInput): Promise<void> {
    for (const field of ['logoAssetKey', 'sealAssetKey'] as const) {
        const key = input[field];
        if (key && !(await tx.pdfAsset.findUnique({ where: { key }, select: { id: true } }))) {
            throw HttpError.badRequest('Upload the image again.', [{ message: 'This image is no longer available. Upload it again.', path: [field] }]);
        }
    }
}

/** The principal company's State is the Company State (GST), so it can't be blank. */
function assertPrincipalState(kind: string, state: string): void {
    if (kind !== 'principal' || state) return;
    const message = 'State is required for the principal company: it decides how GST is charged.';
    throw HttpError.badRequest(message, [{ path: ['state'], message }]);
}

async function findCompany(tx: TransactionClient, id: string): Promise<Company> {
    const row = await tx.company.findUnique({ where: { id }, include: WITH_ACCOUNTS });
    if (!row) throw HttpError.notFound('Company not found');
    return row;
}

async function assertNameFree(tx: TransactionClient, companyName: string, exceptId?: string): Promise<void> {
    const clash = await tx.company.findFirst({ where: { companyName, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
    if (clash) {
        const message = `'${companyName}' is already one of your companies.`;
        throw HttpError.conflict(message, [{ path: ['companyName'], message }]);
    }
}

/** Number codes tell the companies' document numbers apart (and name their counters), so no two may share one. */
async function assertNumberCodeFree(tx: TransactionClient, numberCode: string | undefined, exceptId?: string): Promise<void> {
    if (!numberCode) return;
    // The database compares case-insensitively: NIPL and nipl are the same code.
    const clash = await tx.company.findFirst({ where: { numberCode, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { companyName: true } });
    if (clash) {
        const message = `${clash.companyName} already has the Number code ${numberCode.toUpperCase()}.`;
        throw HttpError.conflict(message, [{ path: ['numberCode'], message }]);
    }
}

// ── The Issuing Company dropdown (quote_company) ────────────────────────────

async function issuingCompanyCategory(tx: TransactionClient) {
    return tx.dropdownCategory.findFirst({ where: { key: ISSUING_COMPANY_CATEGORY_KEY, deletedAt: null }, select: { id: true } });
}

/**
 * Puts the company's option in step with it: present under its name (renamed from `previousName`, records following),
 * active while the company is, a system option, and the default only for the principal company. Returns the modules
 * whose records were rewritten by a rename. No dropdown (an admin deleted it) = nothing to keep in step.
 */
async function syncOption(tx: TransactionClient, company: CompanyRecord, previousName?: string): Promise<CrmModuleKey[]> {
    const category = await issuingCompanyCategory(tx);
    if (!category) return [];
    let modules: CrmModuleKey[] = [];
    let option = await tx.dropdownOption.findFirst({ where: { categoryId: category.id, value: previousName ?? company.companyName } });
    if (option && previousName !== undefined && previousName !== company.companyName) {
        const moved = await changeOptionValue(tx, option, company.companyName);
        modules = moved?.modules ?? [];
        option = await tx.dropdownOption.findUnique({ where: { id: option.id } });
    }
    const data = { label: company.companyName, isActive: company.isActive, isSystem: true, isDefault: company.kind === 'principal' };
    if (option) {
        await tx.dropdownOption.update({ where: { id: option.id }, data });
    } else {
        const last = await tx.dropdownOption.aggregate({ where: { categoryId: category.id }, _max: { sortOrder: true } });
        await tx.dropdownOption.create({ data: { ...data, categoryId: category.id, value: company.companyName, sortOrder: (last._max.sortOrder ?? 0) + 10 } });
    }
    if (company.kind === 'principal') {
        // One default: the principal company.
        await tx.dropdownOption.updateMany({ where: { categoryId: category.id, value: { not: company.companyName }, isDefault: true }, data: { isDefault: false } });
    }
    return modules;
}

async function afterWrite(recordModules: CrmModuleKey[]): Promise<void> {
    await Promise.all([
        cacheService.invalidate(COMPANIES_CACHE_KEY),
        invalidateFormConfigCaches(),
        ...[...new Set(recordModules)].map((module) => cacheService.invalidateEntityCaches(module)),
    ]);
}

/** The principal company's State is the Company State: saved through Company Settings (GST split, audit, caches). */
async function syncCompanyState(company: CompanyDto, user: AuthUser): Promise<void> {
    if (company.kind !== 'principal' || !company.state) return;
    if ((await companySettingsService.companyState()) === company.state) return;
    await companySettingsService.setCompanyState(company.state, user);
}

/** The list with the principal company's State read from the Company State (the GST source of truth). */
async function withCompanyState(companies: CompanyDto[]): Promise<CompanyDto[]> {
    const principal = companies.find((c) => c.kind === 'principal');
    if (!principal) return companies;
    const companyState = await companySettingsService.companyState();
    return companies.map((c) => (c === principal ? { ...c, state: companyState } : c));
}

export const companyService = {
    /** GET (any signed-in user): principal first, then branches; inactive ones included. */
    async list(): Promise<CompanyDto[]> {
        return withCompanyState(await cachedAll());
    },

    /**
     * The details a quotation PDF prints for its Issuing Company, or null when it names none of our companies (the
     * template's own company details print then). Never throws: a read failure prints the template's details.
     */
    async issuerFor(issuingCompany: string | null | undefined): Promise<IssuerDetails | null> {
        try {
            const company = findIssuer(await this.list(), issuingCompany);
            return company ? toIssuerDetails(company) : null;
        } catch (err) {
            logger.warn({ err: (err as Error).message }, 'Companies could not be read; the PDF prints the template company details');
            return null;
        }
    },

    /**
     * The principal company's details, which records without an Issuing Company (contracts, CRM-433) print as the
     * company; null when there is none. Never throws: a read failure prints the template's company details.
     */
    async principalIssuer(): Promise<IssuerDetails | null> {
        try {
            const principal = (await this.list()).find((c) => c.kind === 'principal');
            return principal ? toIssuerDetails(principal) : null;
        } catch (err) {
            logger.warn({ err: (err as Error).message }, 'Companies could not be read; the PDF prints the template company details');
            return null;
        }
    },

    /**
     * The Quotation PDF templates a quotation issued from `issuingCompany` prints with (Admin › PDF Templates, Jira
     * CRM-359); empty = any active template. Never throws: a read failure falls back to every active template.
     */
    async quotationPdfTemplatesFor(issuingCompany: string | null | undefined): Promise<string[]> {
        try {
            return findIssuer(await this.list(), issuingCompany)?.quotationPdfTemplateIds ?? [];
        } catch (err) {
            logger.warn({ err: (err as Error).message }, 'Companies could not be read; the default PDF template is used');
            return [];
        }
    },

    /**
     * PUT /api/pdf-templates/:id/companies (Customization admin, Jira CRM-359): exactly `companyIds` are linked to this
     * active Quotation template. Links to other templates stay (a company may use several, a template serve several).
     * Each company whose links change is audited as `Company UPDATE`.
     */
    async setQuotationPdfTemplateCompanies(templateId: string, body: unknown, user: AuthUser): Promise<CompanyDto[]> {
        const ids = [...new Set(templateCompaniesSchema.parse(body).companyIds)];
        await runInTransaction(async (tx) => {
            await acquireLocks(tx, [LOCK_KEY]);
            const template = await tx.pdfTemplate.findFirst({ where: { id: templateId, isDeleted: false }, select: { module: true, isActive: true } });
            if (!template) throw HttpError.notFound('PDF template not found');
            if (template.module !== 'QUOTATION') throw HttpError.badRequest('Only Quotation templates can be picked for an issuing company.');
            if (!template.isActive && ids.length > 0) throw HttpError.badRequest('Activate the template before picking companies for it.');
            const known = new Set((await tx.company.findMany({ select: { id: true } })).map((c) => c.id));
            if (ids.some((id) => !known.has(id))) {
                throw HttpError.badRequest('A picked company no longer exists. Reload the page and try again.', [{ path: ['companyIds'], message: 'Unknown company.' }]);
            }
            const before = new Set((await tx.companyPdfTemplate.findMany({ where: { templateId }, select: { companyId: true } })).map((l) => l.companyId));
            const wanted = new Set(ids);
            const removed = [...before].filter((id) => !wanted.has(id));
            const added = ids.filter((id) => !before.has(id));
            if (removed.length) await tx.companyPdfTemplate.deleteMany({ where: { templateId, companyId: { in: removed } } });
            if (added.length) await tx.companyPdfTemplate.createMany({ data: added.map((companyId) => ({ companyId, templateId })) });
            for (const [companyIds, change] of [
                [added, { added: templateId }],
                [removed, { removed: templateId }],
            ] as const) {
                for (const companyId of companyIds) {
                    await tx.company.update({ where: { id: companyId }, data: { updatedBy: user.username } });
                    await auditService.record(tx, { entityType: 'Company', entityId: companyId, action: 'UPDATE', changedBy: user.username, changes: { quotationPdfTemplates: change } });
                }
            }
        });
        await cacheService.invalidate(COMPANIES_CACHE_KEY);
        return this.list();
    },

    /** POST (admin): a branch company, or the principal company while there is none. */
    async create(body: unknown, user: AuthUser): Promise<CompanyDto> {
        const input = saveCompanySchema.parse(body);
        const state = await resolveState(input.state);
        const { saved, modules } = await runInTransaction(async (tx) => {
            await acquireLocks(tx, [LOCK_KEY]);
            await assertNameFree(tx, input.companyName);
            await assertNumberCodeFree(tx, input.numberCode);
            await assertImagesExist(tx, input);
            const hasPrincipal = (await tx.company.count({ where: { kind: 'principal' } })) > 0;
            assertPrincipalState(hasPrincipal ? 'branch' : 'principal', state);
            const last = await tx.company.aggregate({ _max: { sortOrder: true } });
            const row = await tx.company.create({
                data: {
                    ...columns(input, state),
                    kind: hasPrincipal ? 'branch' : 'principal',
                    sortOrder: (last._max.sortOrder ?? 0) + 10,
                    createdBy: user.username,
                    updatedBy: user.username,
                },
                include: WITH_ACCOUNTS,
            });
            const accounts = input.bankAccounts?.length ? await saveBankAccounts(tx, row.id, [], input.bankAccounts) : null;
            const moved = await syncOption(tx, row);
            await auditService.record(tx, {
                entityType: 'Company',
                entityId: row.id,
                action: 'CREATE',
                changedBy: user.username,
                changes: { ...columns(input, state), kind: row.kind, ...(accounts ? { bankAccounts: accounts.bankAccounts.to } : {}) },
            });
            return { saved: toDto(accounts ? await loadCompany(tx, row.id) : row), modules: moved };
        });
        await afterWrite(modules);
        await syncCompanyState(saved, user);
        return saved;
    },

    /** PUT (admin): every detail; a rename renames the Issuing Company option and the quotations issued from it. */
    async update(id: string, body: unknown, user: AuthUser): Promise<CompanyDto> {
        const input = saveCompanySchema.parse(body);
        const state = await resolveState(input.state);
        const { saved, modules } = await runInTransaction(async (tx) => {
            await acquireLocks(tx, [LOCK_KEY]);
            const before = await findCompany(tx, id);
            if (before.companyName !== input.companyName) await assertNameFree(tx, input.companyName, id);
            assertPrincipalState(before.kind, state);
            await assertNumberCodeFree(tx, input.numberCode, id);
            await assertImagesExist(tx, input);
            await tx.company.update({ where: { id }, data: { ...columns(input, state), updatedBy: user.username } });
            const accounts = input.bankAccounts ? await saveBankAccounts(tx, id, before.bankAccounts, input.bankAccounts) : null;
            const row = await loadCompany(tx, id);
            const moved = await syncOption(tx, row, before.companyName);
            const changes = { ...diffRecords(columns(toInput(before), before.state ?? ''), columns(input, state)), ...(accounts ?? {}) };
            if (Object.keys(changes).length > 0) {
                await auditService.record(tx, { entityType: 'Company', entityId: id, action: 'UPDATE', changedBy: user.username, changes });
            }
            return { saved: toDto(row), modules: moved };
        });
        await afterWrite(modules);
        await syncCompanyState(saved, user);
        return saved;
    },

    /** PATCH status (admin): a branch leaves (or rejoins) the Issuing Company dropdown. The principal stays active. */
    async setActive(id: string, body: unknown, user: AuthUser): Promise<CompanyDto> {
        const { isActive } = companyStatusSchema.parse(body);
        const saved = await runInTransaction(async (tx) => {
            await acquireLocks(tx, [LOCK_KEY]);
            const before = await findCompany(tx, id);
            if (before.kind === 'principal' && !isActive) {
                throw HttpError.badRequest('The principal company is always active. Make another company the principal company first.');
            }
            if (before.isActive === isActive) return toDto(before);
            const row = await tx.company.update({ where: { id }, data: { isActive, updatedBy: user.username }, include: WITH_ACCOUNTS });
            await syncOption(tx, row);
            await auditService.record(tx, {
                entityType: 'Company',
                entityId: id,
                action: 'UPDATE',
                changedBy: user.username,
                changes: { isActive: { from: before.isActive, to: isActive } },
            });
            return toDto(row);
        });
        await afterWrite([]);
        return saved;
    },

    /**
     * POST make-principal (admin): this company becomes the principal company (and the Issuing Company default); the
     * previous one becomes a branch. Its State becomes the Company State (GST).
     */
    async makePrincipal(id: string, user: AuthUser): Promise<CompanyDto> {
        const saved = await runInTransaction(async (tx) => {
            await acquireLocks(tx, [LOCK_KEY]);
            const before = await findCompany(tx, id);
            if (before.kind === 'principal') return toDto(before);
            if (!before.state) {
                const message = `Fill in ${before.companyName}'s State first: the principal company's State decides how GST is charged.`;
                throw HttpError.badRequest(message, [{ path: ['state'], message }]);
            }
            const previous = await tx.company.findFirst({ where: { kind: 'principal' } });
            if (previous) {
                const demoted = await tx.company.update({ where: { id: previous.id }, data: { kind: 'branch', sortOrder: before.sortOrder, updatedBy: user.username } });
                await syncOption(tx, demoted);
                await auditService.record(tx, {
                    entityType: 'Company',
                    entityId: previous.id,
                    action: 'UPDATE',
                    changedBy: user.username,
                    changes: { kind: { from: 'principal', to: 'branch' } },
                });
            }
            const row = await tx.company.update({
                where: { id },
                data: { kind: 'principal', isActive: true, sortOrder: previous?.sortOrder ?? 0, updatedBy: user.username },
                include: WITH_ACCOUNTS,
            });
            await syncOption(tx, row);
            await auditService.record(tx, {
                entityType: 'Company',
                entityId: id,
                action: 'UPDATE',
                changedBy: user.username,
                changes: { kind: { from: 'branch', to: 'principal' } },
            });
            return toDto(row);
        });
        await afterWrite([]);
        await syncCompanyState(saved, user);
        return saved;
    },
};

/** A stored row as save input (for the audit diff). */
function toInput(row: CompanyRecord): SaveCompanyInput {
    return {
        companyName: row.companyName,
        gstNumber: row.gstNumber ?? undefined,
        pan: row.pan ?? undefined,
        phone: row.phone ?? undefined,
        email: row.email ?? undefined,
        website: row.website ?? undefined,
        address: row.address ?? undefined,
        city: row.city ?? undefined,
        state: row.state ?? undefined,
        postalCode: row.postalCode ?? undefined,
        numberCode: row.numberCode ?? undefined,
        logoAssetKey: row.logoAssetKey ?? undefined,
        sealAssetKey: row.sealAssetKey ?? undefined,
        brandColor: row.brandColor ?? undefined,
    };
}

/**
 * Start-up: while there are no companies yet, one per Issuing Company option (the default option, else the first,
 * becomes the principal company and takes the Company State). Never touches existing companies.
 */
export async function ensureCompaniesSeeded(): Promise<void> {
    if ((await prisma.company.count()) > 0) return;
    const companyState = await companySettingsService.companyState();
    const created = await runInTransaction(async (tx) => {
        await acquireLocks(tx, [LOCK_KEY]);
        if ((await tx.company.count()) > 0) return 0;
        const category = await issuingCompanyCategory(tx);
        if (!category) return 0;
        const options = await tx.dropdownOption.findMany({ where: { categoryId: category.id, isActive: true }, orderBy: { sortOrder: 'asc' } });
        if (options.length === 0) return 0;
        const principal = options.find((o) => o.isDefault) ?? options[0];
        let sortOrder = 0;
        for (const option of [principal, ...options.filter((o) => o !== principal)]) {
            const isPrincipal = option === principal;
            const row = await tx.company.create({
                data: {
                    kind: isPrincipal ? 'principal' : 'branch',
                    companyName: option.value,
                    state: isPrincipal && companyState ? companyState : null,
                    sortOrder: (sortOrder += 10),
                    createdBy: 'system',
                    updatedBy: 'system',
                },
            });
            await syncOption(tx, row);
        }
        return options.length;
    });
    if (created > 0) {
        await afterWrite([]);
        logger.info({ created }, 'Companies created from the Issuing Company options');
    }
}

/** Start-up wrapper: a seeding failure must not stop the API. */
export async function seedCompaniesSafely(): Promise<void> {
    try {
        await ensureCompaniesSeeded();
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Company seeding skipped');
    }
}
