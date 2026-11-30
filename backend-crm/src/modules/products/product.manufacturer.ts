import type { TransactionClient } from '../../config/prisma.js';
import { invalidateFormConfigCaches } from '../form-configs/formConfig.service.js';
import { importMemo } from '../../services/importScope.js';
import { acquireLocks } from '../shared/transactions.js';

/** The Manufacturer dropdown (Form Builder › Dropdowns › Products › Manufacturer). */
export const MANUFACTURER_CATEGORY_KEY = 'product_manufacturer';

/** The live Manufacturer dropdown category, if there is one. An import reads it once (CRM-170). */
export async function manufacturerCategory(tx: TransactionClient): Promise<{ id: string } | null> {
    const category = await importMemo('manufacturer:category', () =>
        tx.dropdownCategory.findUnique({ where: { key: MANUFACTURER_CATEGORY_KEY }, select: { id: true, deletedAt: true } }),
    );
    return category && !category.deletedAt ? { id: category.id } : null;
}

/**
 * Lowercased manufacturers an import already found in the dropdown (outside an import, a new empty set each time):
 * they need no lock and no lookup for the next rows.
 */
export const knownManufacturers = () => importMemo('manufacturer:known', async () => new Set<string>());

/** The lock that makes "look up, then add" a manufacturer race-free. */
export const manufacturerLockKey = (value: string) => `product:manufacturer:${value.toLowerCase()}`;

/** sortOrder of a new option: after the category's last one. */
export const MANUFACTURER_SORT_STEP = 10;

/**
 * Adds a product's Manufacturer to the Manufacturer dropdown when it isn't an option yet, so the next product offers
 * it. Names match ignoring case (the column's collation): "dell" is the existing "Dell". An archived option counts as
 * present (the admin archived it on purpose). Nothing happens when the dropdown was deleted. Runs inside the caller's
 * transaction; returns whether an option was added, so the caller drops the form-config cache after the commit.
 */
export async function ensureManufacturerOption(tx: TransactionClient, manufacturer: string | null | undefined): Promise<boolean> {
    const value = (manufacturer ?? '').trim();
    if (!value) return false;
    const category = await manufacturerCategory(tx);
    if (!category) return false;
    const known = await knownManufacturers();
    if (known.has(value.toLowerCase())) return false;
    // Two products saved at once with the same new manufacturer add it once.
    await acquireLocks(tx, [manufacturerLockKey(value)]);
    const existing = await tx.dropdownOption.findFirst({ where: { categoryId: category.id, value }, select: { id: true } });
    if (existing) {
        // Only options found already stored are remembered: one this import adds could still roll back with its row.
        known.add(value.toLowerCase());
        return false;
    }
    const last = await tx.dropdownOption.aggregate({ where: { categoryId: category.id }, _max: { sortOrder: true } });
    await tx.dropdownOption.create({
        data: { categoryId: category.id, value, label: value, sortOrder: (last._max.sortOrder ?? 0) + MANUFACTURER_SORT_STEP },
    });
    return true;
}

/** Drops the cached form configuration after new manufacturers were added (call after the transaction commits). */
export async function afterManufacturersAdded(added: boolean): Promise<void> {
    if (added) await invalidateFormConfigCaches();
}
