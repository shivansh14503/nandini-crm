import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { decimalToNumber, parseStringArray, toDateOnly } from '../../utils/mappers.js';
import { CONTRACT_CREATE_YES, ACTIVE_PRODUCT_STATUS } from '../products/product.validator.js';
import { opportunityLabel } from '../shared/opportunityLabel.js';
import type { CreateRecordModule, WorkflowModule } from './workflow.constants.js';
import type { CreateRecordProduct } from './workflow.core.js';
import { catalogLine, catalogProductProblem, createCopyOf, type CatalogProduct, type ContractSourceLine } from './workflow.create.js';

/**
 * What "Create a record" reads (CRM-645): the record a new one is copied from ("Copy from this record") and the
 * Product Catalog rows of the products it names. The rules of what is copied are in workflow.create.ts.
 */

export interface CopiedRecord {
    /** Form-shaped values of the new record (links by id and name). */
    values: Record<string, unknown>;
    /** Line items of a new opportunity, in the form's shape. */
    lines: Record<string, unknown>[];
    /** A contract copied from an opportunity: its lines' contract settings, and the titles it already has contracts for. */
    contracts: { lines: ContractSourceLine[]; existingTitles: string[] } | null;
}

const lineInclude = { orderBy: { sortOrder: 'asc' }, include: { product: { select: { contractCreate: true, contractTitle: true } } } } as const;

type SourceLine = {
    productId: string | null;
    productName: string;
    quantity: Prisma.Decimal;
    rate: Prisma.Decimal;
    discount: Prisma.Decimal;
    discountType: string;
    taxRate: string;
    description: string | null;
    note: string | null;
    tallySerialNo: string | null;
    product: { contractCreate: string; contractTitle: string | null } | null;
};

/** An opportunity line as a new opportunity's line (the catalog's MRP and GST replace the rate when it is a catalog product). */
const copiedLine = (line: SourceLine, tallySerialNo = line.tallySerialNo): Record<string, unknown> => ({
    ...(line.productId ? { productId: line.productId } : {}),
    productName: line.productName,
    quantity: decimalToNumber(line.quantity),
    rate: decimalToNumber(line.rate),
    discount: decimalToNumber(line.discount),
    discountType: line.discountType,
    taxRate: line.taxRate,
    description: line.description ?? '',
    note: line.note ?? '',
    ...(tallySerialNo ? { tallySerialNo } : {}),
});

const sameTitle = (a: string | null | undefined, b: string | null | undefined) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

async function liveOpportunity(id: string) {
    const opportunity = await prisma.opportunity.findFirst({ where: { id, isDeleted: false }, include: { lineItems: lineInclude } });
    if (!opportunity) throw new Error('The opportunity to copy from is no longer there.');
    return opportunity;
}

/** The values of the record a new `target` record is copied from. Throws when it can't be (gone, nothing to copy). */
export async function copyForCreate(target: CreateRecordModule, source: WorkflowModule, sourceId: string): Promise<CopiedRecord> {
    if (!createCopyOf(target, source)) throw new Error('This record can not be copied into the new one.');
    if (source === 'opportunities') {
        const opportunity = await liveOpportunity(sourceId);
        const customer = {
            organizationName: opportunity.organizationName,
            organizationId: opportunity.organizationId ?? undefined,
            contact: opportunity.contact,
            contactId: opportunity.contactId ?? undefined,
        };
        if (target === 'contracts') {
            const existing = await prisma.contract.findMany({ where: { opportunityId: opportunity.id, isDeleted: false }, select: { contractTitle: true } });
            return {
                values: {
                    ...customer,
                    opportunityId: opportunity.id,
                    opportunity: opportunityLabel(opportunity),
                    invoiceNo: opportunity.invoiceNo ?? '',
                    invoiceDate: toDateOnly(opportunity.invoiceDate),
                },
                lines: [],
                contracts: { lines: opportunity.lineItems, existingTitles: existing.map((c) => c.contractTitle) },
            };
        }
        return {
            values: {
                ...customer,
                contactNumber: opportunity.contactNumber ?? '',
                contactEmail: opportunity.contactEmail ?? '',
                productCategory: parseStringArray(opportunity.productCategoryJson),
            },
            lines: opportunity.lineItems.map((line) => copiedLine(line)),
            contracts: null,
        };
    }
    // A contract into an opportunity: its renewal deal.
    const contract = await prisma.contract.findFirst({ where: { id: sourceId, isDeleted: false } });
    if (!contract) throw new Error('The contract to copy from is no longer there.');
    const serial = contract.tallySerialNo?.trim() || null;
    // The lines its opportunity sold of its Contract Title, the contract's serial on the first.
    let lines: Record<string, unknown>[] = [];
    if (contract.opportunityId) {
        const opportunity = await prisma.opportunity.findFirst({ where: { id: contract.opportunityId, isDeleted: false }, include: { lineItems: lineInclude } });
        const titled = (opportunity?.lineItems ?? []).filter((line) => line.product?.contractCreate === CONTRACT_CREATE_YES && sameTitle(line.product.contractTitle, contract.contractTitle));
        lines = titled.map((line, i) => copiedLine(line, i === 0 && serial ? serial : line.tallySerialNo));
    }
    // Else the catalog's product of that title (several may share one: the first by name).
    if (lines.length === 0) {
        const product = await prisma.product.findFirst({
            where: { isDeleted: false, status: ACTIVE_PRODUCT_STATUS, contractCreate: CONTRACT_CREATE_YES, contractTitle: contract.contractTitle },
            orderBy: { productName: 'asc' },
        });
        if (!product) throw new Error(`No Active product of the Product Catalog has the Contract Title "${contract.contractTitle}", so the opportunity would have no line item.`);
        const row = toCatalogProduct(product);
        const problem = catalogProductProblem(row);
        if (problem) throw new Error(problem);
        lines = [catalogLine(row, 1, serial)];
    }
    return {
        values: {
            organizationName: contract.organizationName,
            organizationId: contract.organizationId ?? undefined,
            contact: contract.contact,
            contactId: contract.contactId ?? undefined,
        },
        lines,
        contracts: null,
    };
}

const toCatalogProduct = (row: {
    id: string;
    productName: string;
    mrp: Prisma.Decimal | null;
    taxRate: string | null;
    description: string | null;
    status: string;
    isDeleted: boolean;
}): CatalogProduct => ({
    id: row.id,
    productName: row.productName,
    mrp: row.mrp ? decimalToNumber(row.mrp) : null,
    taxRate: row.taxRate,
    description: row.description,
    status: row.status,
    isDeleted: row.isDeleted,
});

const PRODUCT_SELECT = { id: true, productName: true, mrp: true, taxRate: true, description: true, status: true, isDeleted: true } as const;

/** The catalog rows of the named products, by id. */
export async function catalogProducts(ids: readonly string[]): Promise<Map<string, CatalogProduct>> {
    if (ids.length === 0) return new Map();
    const rows = await prisma.product.findMany({ where: { id: { in: [...ids] } }, select: PRODUCT_SELECT });
    return new Map(rows.map((row) => [row.id, toCatalogProduct(row)]));
}

/** The line items of the products an action names. Throws naming a product that can't be one any more. */
export async function namedProductLines(products: readonly CreateRecordProduct[]): Promise<Record<string, unknown>[]> {
    const catalog = await catalogProducts(products.map((p) => p.productId));
    return products.map((p) => {
        const product = catalog.get(p.productId);
        const problem = catalogProductProblem(product);
        if (problem || !product) throw new Error(problem ?? 'A product of this action is no longer in the Product Catalog.');
        return catalogLine(product, p.quantity);
    });
}

/** Product Category values covering the lines' products: `selected` plus each catalog product's own category. */
export async function lineCategories(selected: readonly string[], lines: readonly Record<string, unknown>[]): Promise<string[]> {
    const ids = [...new Set(lines.map((line) => line.productId).filter((id): id is string => typeof id === 'string' && id !== ''))];
    const rows = ids.length ? await prisma.product.findMany({ where: { id: { in: ids } }, select: { productCategory: true } }) : [];
    const out = [...selected];
    for (const category of rows.map((row) => row.productCategory?.trim() ?? '')) {
        if (category && !out.some((c) => c.trim().toLowerCase() === category.toLowerCase())) out.push(category);
    }
    return out;
}
