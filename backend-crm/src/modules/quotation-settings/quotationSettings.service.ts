import { prisma } from '../../config/prisma.js';
import { logger } from '../../config/logger.js';
import { companyService, findIssuer } from '../company-settings/company.service.js';
import { formConfigService, type FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { settingsService } from '../settings/settings.service.js';
import { QUOTATION_SETTINGS, type CompanyQuotationDefaults, type QuotationSettings } from './quotationSettings.setting.js';

/** One issuing company's quotation defaults, as current option values (null = none, or no longer an active option). */
export interface CompanyQuotationDefaultsDto {
    companyId: string;
    companyName: string;
    pdfTemplateId: string | null;
    validationPeriod: string | null;
    termsTemplate: string | null;
    paymentTerms: string | null;
}

/** GET /api/quotation-settings: what the quotation and opportunity forms start with. */
export interface QuotationSettingsDto {
    roundOff: boolean;
    /** Active companies with at least one default. */
    companies: CompanyQuotationDefaultsDto[];
}

/** The quotation form fields whose default option a company can set, and the setting key holding the option id. */
const OPTION_DEFAULTS = [
    { fieldKey: 'validationPeriod', idKey: 'validationPeriodId', dtoKey: 'validationPeriod' },
    { fieldKey: 'termsAndCondition', idKey: 'termsTemplateId', dtoKey: 'termsTemplate' },
    { fieldKey: 'paymentTerms', idKey: 'paymentTermsId', dtoKey: 'paymentTerms' },
] as const;

/** Active option value by id, for each field's dropdown (the one the field uses in the Form Builder). */
function optionValuesByField(configs: FormConfigsPayload): Map<string, Map<string, string>> {
    const fields = configs.fieldsByModule.quotations ?? [];
    const result = new Map<string, Map<string, string>>();
    for (const { fieldKey } of OPTION_DEFAULTS) {
        const field = fields.find((f) => f.fieldKey === fieldKey && !f.isDeleted);
        const category = field?.dropdownCategoryId ? configs.categories.find((c) => c.id === field.dropdownCategoryId) : undefined;
        result.set(fieldKey, new Map((category?.options ?? []).filter((o) => o.isActive).map((o) => [o.id, o.value])));
    }
    return result;
}

async function activeTemplateIds(): Promise<Set<string>> {
    const rows = await prisma.pdfTemplate.findMany({ where: { module: 'QUOTATION', isDeleted: false, isActive: true }, select: { id: true } });
    return new Set(rows.map((r) => r.id));
}

/** Pure: the stored ids resolved against the live options, templates and companies. */
export function resolveQuotationSettings(
    settings: QuotationSettings,
    companies: readonly { id: string; companyName: string; isActive: boolean }[],
    optionValues: Map<string, Map<string, string>>,
    templateIds: ReadonlySet<string>,
): QuotationSettingsDto {
    const resolved: CompanyQuotationDefaultsDto[] = [];
    for (const company of companies) {
        const stored: CompanyQuotationDefaults | undefined = settings.companies[company.id];
        if (!company.isActive || !stored) continue;
        const dto: CompanyQuotationDefaultsDto = {
            companyId: company.id,
            companyName: company.companyName,
            pdfTemplateId: stored.pdfTemplateId && templateIds.has(stored.pdfTemplateId) ? stored.pdfTemplateId : null,
            validationPeriod: null,
            termsTemplate: null,
            paymentTerms: null,
        };
        for (const { fieldKey, idKey, dtoKey } of OPTION_DEFAULTS) {
            const optionId = stored[idKey];
            dto[dtoKey] = (optionId && optionValues.get(fieldKey)?.get(optionId)) || null;
        }
        if (dto.pdfTemplateId || dto.validationPeriod || dto.termsTemplate || dto.paymentTerms) resolved.push(dto);
    }
    return { roundOff: settings.roundOff, companies: resolved };
}

export const quotationSettingsService = {
    async get(): Promise<QuotationSettingsDto> {
        const [settings, companies, configs, templateIds] = await Promise.all([
            settingsService.read(QUOTATION_SETTINGS),
            companyService.list(),
            formConfigService.getAllConfigs(true),
            activeTemplateIds(),
        ]);
        return resolveQuotationSettings(settings, companies, optionValuesByField(configs), templateIds);
    },

    /**
     * The PDF template a quotation issued from `issuingCompany` prints with when none is picked, or null for the
     * module's default. Never throws: a read failure falls back to the default template.
     */
    async pdfTemplateFor(issuingCompany: string | null | undefined): Promise<string | null> {
        try {
            const [settings, companies] = await Promise.all([settingsService.read(QUOTATION_SETTINGS), companyService.list()]);
            const company = findIssuer(companies, issuingCompany);
            return (company && settings.companies[company.id]?.pdfTemplateId) || null;
        } catch (err) {
            logger.warn({ err: (err as Error).message }, 'Quotation settings could not be read; the default PDF template is used');
            return null;
        }
    },
};
