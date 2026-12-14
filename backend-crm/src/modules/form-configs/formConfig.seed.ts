import { prisma } from '../../config/prisma.js';
import type { TransactionClient } from '../../config/prisma.js';
import { logger } from '../../config/logger.js';
import { CACHE_KEYS, cacheService } from '../../services/cache.service.js';
import { splitLegacyCustomerResponse } from './customerResponseSplit.js';
import { CONVERT_FIELD_NAMES, DEFAULT_CATEGORIES, DEFAULT_FIELDS, DEFAULT_SELECTED_OPTIONS, isConvertModule, isFieldTombstoned, sectionKeyFromLabel, type DefaultOption } from './formConfig.defaults.js';

const toOption = (option: string | DefaultOption): DefaultOption => (typeof option === 'string' ? { value: option } : option);

/**
 * Inserts any default dropdown category / option / built-in field that is missing, without touching what an
 * admin has customized (labels, order, options, visibility, …). Safe to run on every start-up.
 *
 * Integrity rules are re-asserted on existing rows, because the API depends on them:
 *  • default system options stay system + active (e.g. lead 'Converted');
 *  • built-in fields stay system, and core-locked ones stay visible, active and (if required) required.
 */
export async function ensureFormConfigsSeeded(): Promise<void> {
    // One list per module for Customer Response (was one shared list): before the defaults, so the split copies
    // the admin's options instead of the defaults creating fresh lists.
    let changed = await splitLegacyCustomerResponse();

    // ── Categories & options ──
    const existingCategories = await prisma.dropdownCategory.findMany({ include: { options: true } });
    const categoriesByKey = new Map(existingCategories.map((c) => [c.key, c]));

    for (const def of DEFAULT_CATEGORIES) {
        let category = categoriesByKey.get(def.key);
        if (!category) {
            const created = await prisma.dropdownCategory.create({
                data: { key: def.key, label: def.label, module: def.module, description: def.description ?? null, isSystem: true },
            });
            category = { ...created, options: [] };
            categoriesByKey.set(def.key, category);
            changed++;
        }
        // Deleted by an admin: the tombstone keeps it from being recreated; leave it (and its options) alone.
        if (category.deletedAt) continue;

        // Option values are unique per dropdown ignoring case (an admin's 'reference' is the default 'Reference').
        const existingValues = new Map(category.options.map((o) => [o.value.toLowerCase(), o]));
        const maxSort = category.options.reduce((max, o) => Math.max(max, o.sortOrder), 0);
        const isNewCategory = category.options.length === 0;
        // A brand-new category gets every default option. An existing one only gets missing *system* options back:
        // non-system defaults the admin permanently deleted must not resurrect on the next start-up.
        const missing = def.options
            .map(toOption)
            .filter((o) => !existingValues.has(o.value.toLowerCase()) && (isNewCategory || o.isSystem));
        if (missing.length > 0) {
            // A brand-new category takes the default order; options added to an existing one go last.
            const base = isNewCategory ? 0 : maxSort;
            await prisma.dropdownOption.createMany({
                data: missing.map((o, index) => ({
                    categoryId: category.id,
                    value: o.value,
                    label: o.label ?? o.value,
                    metaJson: o.meta ? JSON.stringify(o.meta) : null,
                    sortOrder: base + (index + 1) * 10,
                    isSystem: Boolean(o.isSystem),
                    isActive: true,
                    // Only a brand-new dropdown takes the default selection: an admin's choice (or clearing it) stands.
                    isDefault: isNewCategory && (DEFAULT_SELECTED_OPTIONS[def.key]?.includes(o.value) ?? false),
                })),
            });
            changed += missing.length;
        }

        const systemValues = def.options.map(toOption).filter((o) => o.isSystem).map((o) => o.value.toLowerCase());
        const drifted = category.options.filter((o) => systemValues.includes(o.value.toLowerCase()) && (!o.isSystem || !o.isActive));
        if (drifted.length > 0) {
            await prisma.dropdownOption.updateMany({ where: { id: { in: drifted.map((o) => o.id) } }, data: { isSystem: true, isActive: true } });
            changed += drifted.length;
        }
    }

    // ── Built-in fields ──
    const existingFields = await prisma.formFieldDefinition.findMany({ where: { isSystem: true } });
    const fieldsByKey = new Map(existingFields.map((f) => [`${f.module}:${f.fieldKey}`, f]));
    const toInsert = DEFAULT_FIELDS.filter((f) => !fieldsByKey.has(`${f.module}:${f.fieldKey}`));
    /** Id of a default dropdown unless an admin deleted it. */
    const liveCategoryId = (key: string | undefined) => {
        const category = key ? categoriesByKey.get(key) : undefined;
        return category && !category.deletedAt ? category.id : null;
    };

    if (toInsert.length > 0) {
        const existingModules = new Set(existingFields.map((f) => f.module));
        // Insert and placement succeed or fail together, so a failed start-up retries both next time.
        await prisma.$transaction(
            async (tx) => {
                // Fields added in the builder never take a built-in field's key (the API reserves them), so no clash on (module, fieldKey).
                await tx.formFieldDefinition.createMany({
                    data: toInsert.map((f) => ({
                module: f.module,
                fieldKey: f.fieldKey,
                label: f.label,
                fieldType: f.fieldType,
                tabKey: f.tabKey,
                sectionKey: sectionKeyFromLabel(f.sectionLabel),
                sectionLabel: f.sectionLabel,
                sortOrder: f.sortOrder,
                isRequired: f.isRequired,
                isCoreLocked: f.isCoreLocked,
                isSystem: true,
                isActive: true,
                isVisibleInDrawer: true,
                // The Opportunities Organization name opens its organization in a new tab (CRM-380); others start off.
                opensRecordInNewTab: f.module === 'opportunities' && f.fieldKey === 'organizationName',
                // The fields Convert Lead has its own inputs for start on it.
                isVisibleInConvert: isConvertModule(f.module) && f.fieldKey in CONVERT_FIELD_NAMES[f.module],
                dropdownCategoryId: liveCategoryId(f.dropdownCategoryKey),
                // A new built-in field whose default dropdown an admin deleted starts hidden (no options to offer).
                isVisibleInForm: !f.dropdownCategoryKey || Boolean(liveCategoryId(f.dropdownCategoryKey)),
                    })),
                });

                // Fields added to a module that already had a configuration (new defaults in a release) would collide
                // with the admin's numbering: slot each in after its section (or tab), keeping the admin's order.
                for (const module of new Set(toInsert.map((f) => f.module))) {
                    if (!existingModules.has(module)) continue;
                    const added = toInsert.filter((f) => f.module === module).map((f) => f.fieldKey);
                    await placeNewFields(tx, module, added);
                }
            },
            { timeout: 120_000, maxWait: 20_000 },
        );
        changed += toInsert.length;
    }

    // Built-in fields that a release gave a default dropdown (e.g. Left Job): link the existing rows to it. Admins
    // can't change a built-in field's list, so an unlinked one only ever predates its list; a list the admin
    // deleted is not live and stays unlinked.
    for (const def of DEFAULT_FIELDS) {
        const row = fieldsByKey.get(`${def.module}:${def.fieldKey}`);
        if (!row || row.dropdownCategoryId || !def.dropdownCategoryKey) continue;
        const categoryId = liveCategoryId(def.dropdownCategoryKey);
        if (!categoryId) continue;
        await prisma.formFieldDefinition.update({ where: { id: row.id }, data: { dropdownCategoryId: categoryId } });
        changed++;
    }

    for (const def of DEFAULT_FIELDS) {
        const row = fieldsByKey.get(`${def.module}:${def.fieldKey}`);
        if (!row) continue;
        // Non-locked built-in fields may be deleted (tombstoned) by an admin: leave those as they are.
        // Only core-locked fields are forced back to active / visible / required.
        if (!def.isCoreLocked && isFieldTombstoned(row.validationRulesJson)) continue;
        // A core-locked Convert Lead input must stay on Convert Lead (the API refuses taking it off), so its rules can
        // always be met there (e.g. Referred By, required for Lead Source CA / Reference).
        const lockedConvertInput =
            def.isCoreLocked && isConvertModule(def.module) && def.fieldKey in CONVERT_FIELD_NAMES[def.module];
        const needsLockFix =
            row.isCoreLocked !== def.isCoreLocked ||
            (def.isCoreLocked && (!row.isActive || !row.isVisibleInForm || (def.isRequired && !row.isRequired))) ||
            (lockedConvertInput && !row.isVisibleInConvert);
        if (!needsLockFix) continue;
        // A field that a release unlocks takes its new default `isRequired` once (it was admin-uneditable until
        // now); from then on it is an ordinary field and the admin's choice stands.
        const unlocking = row.isCoreLocked && !def.isCoreLocked;
        // A field that a release locks takes its default `isRequired` (and Convert Lead's) too: the admin can't turn
        // a locked field's Required off, so an earlier choice would stick. A lock-only field (Referred By) is
        // required by its own rule only, e.g. when the Lead Source asks for it, never by the configuration.
        const locking = !row.isCoreLocked && def.isCoreLocked;
        await prisma.formFieldDefinition.update({
            where: { id: row.id },
            data: {
                isCoreLocked: def.isCoreLocked,
                ...(def.isCoreLocked
                    ? {
                          isActive: true,
                          isVisibleInForm: true,
                          validationRulesJson: isFieldTombstoned(row.validationRulesJson) ? null : row.validationRulesJson,
                          ...(locking ? { isRequired: def.isRequired, convertIsRequired: null } : def.isRequired ? { isRequired: true } : {}),
                          ...(lockedConvertInput ? { isVisibleInConvert: true } : {}),
                      }
                    : unlocking
                      ? { isRequired: def.isRequired }
                      : {}),
            },
        });
        changed++;
    }

    changed += await removeRetiredFields();
    changed += await retireContractTitleDropdown();

    // Always: a migration run before this start-up may have changed the configuration behind the cache's back.
    await cacheService.invalidatePattern(`${CACHE_KEYS.lookups('form-configs')}*`);
    if (changed > 0) logger.info({ changed }, 'Form & dropdown configuration defaults seeded');
}

/**
 * Field labels that must not appear on any form (Jira CRM-108: "Zz Rename Check", a field left over from trying a
 * rename in Form Builder). Matched ignoring case and outer spaces, in every module, on every start-up, so the field
 * goes even before (or without) migration 20261220090000_product_catalog_dropdowns, which also clears its values.
 */
export const RETIRED_FIELD_LABELS: readonly string[] = ['Zz Rename Check'];

/**
 * Removes fields labelled with a retired label: a custom field is deleted; a built-in field (relabelled by the rename
 * test) gets its default label back. Returns how many rows changed.
 */
async function removeRetiredFields(): Promise<number> {
    const retired = new Set(RETIRED_FIELD_LABELS.map((l) => l.trim().toLowerCase()));
    const rows = await prisma.formFieldDefinition.findMany({ select: { id: true, module: true, fieldKey: true, label: true, isSystem: true } });
    const hits = rows.filter((r) => retired.has(r.label.trim().toLowerCase()));
    let changed = 0;
    for (const row of hits) {
        if (!row.isSystem) {
            await prisma.formFieldDefinition.delete({ where: { id: row.id } });
            changed++;
            continue;
        }
        const def = DEFAULT_FIELDS.find((f) => f.module === row.module && f.fieldKey === row.fieldKey);
        if (!def) continue;
        await prisma.formFieldDefinition.update({ where: { id: row.id }, data: { label: def.label } });
        changed++;
    }
    if (changed > 0) logger.info({ changed, fields: hits.map((h) => `${h.module}:${h.fieldKey}`) }, 'Retired form fields removed');
    return changed;
}

/** The Contract Title dropdown that the Product Catalog replaced (CRM-458). */
const RETIRED_CONTRACT_TITLE_DROPDOWN = 'contract_title';

/**
 * Contract Title now lists the Product Catalog's products set to Contract Create = Yes (CRM-458), so its old dropdown
 * goes: the field is unlinked and the dropdown tombstoned, keeping its options so nothing is lost. Contracts keep the
 * title they were saved with. Runs on every start-up and changes nothing once done. Returns how many rows changed.
 */
async function retireContractTitleDropdown(): Promise<number> {
    const category = await prisma.dropdownCategory.findFirst({ where: { key: RETIRED_CONTRACT_TITLE_DROPDOWN, module: 'contracts' } });
    if (!category) return 0;
    const unlinked = await prisma.formFieldDefinition.updateMany({
        where: { module: 'contracts', fieldKey: 'contractTitle', isSystem: true, dropdownCategoryId: category.id },
        data: { dropdownCategoryId: null },
    });
    let changed = unlinked.count;
    if (!category.deletedAt) {
        await prisma.dropdownCategory.update({ where: { id: category.id }, data: { deletedAt: new Date() } });
        changed++;
    }
    if (changed > 0) logger.info({ changed }, 'Old Contract Title dropdown retired (Product Catalog now lists the titles)');
    return changed;
}

/** Key of the default field listed just before `fieldKey` in the same module, tab and section, if any. */
function defaultPredecessor(module: string, fieldKey: string): string | undefined {
    const index = DEFAULT_FIELDS.findIndex((f) => f.module === module && f.fieldKey === fieldKey);
    const prev = index > 0 ? DEFAULT_FIELDS[index - 1] : undefined;
    const self = DEFAULT_FIELDS[index];
    return prev && self && prev.module === module && prev.tabKey === self.tabKey && prev.sectionLabel === self.sectionLabel
        ? prev.fieldKey
        : undefined;
}

/**
 * Places newly inserted built-in fields (`fieldKeys`, in default order) of a module: each goes after the last
 * field of its tab + section, else of its tab, else at the end (as the API's placeField does); then the module is
 * renumbered 10, 20, … Computed in memory so only rows whose number changes are written.
 */
async function placeNewFields(tx: TransactionClient, module: string, fieldKeys: string[]): Promise<void> {
    const all = await tx.formFieldDefinition.findMany({
        where: { module },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, fieldKey: true, isSystem: true, tabKey: true, sectionKey: true, sortOrder: true },
    });
    const isNew = (f: (typeof all)[number]) => f.isSystem && fieldKeys.includes(f.fieldKey);
    const ordered = all.filter((f) => !isNew(f));
    for (const key of fieldKeys) {
        const field = all.find((f) => f.isSystem && f.fieldKey === key);
        if (!field) continue;
        const lastIndex = (match: (f: (typeof all)[number]) => boolean) => ordered.reduce((idx, f, i) => (match(f) ? i : idx), -1);
        // Prefer the spot the defaults give it: right after the field that precedes it there, when that field is
        // still in the same tab + section (e.g. Trade Name goes after Organization Name, not at the section's end).
        const predecessor = defaultPredecessor(module, key);
        let at = predecessor
            ? lastIndex((f) => f.isSystem && f.fieldKey === predecessor && f.tabKey === field.tabKey && f.sectionKey === field.sectionKey)
            : -1;
        if (at < 0) at = lastIndex((f) => f.tabKey === field.tabKey && f.sectionKey === field.sectionKey);
        if (at < 0) at = lastIndex((f) => f.tabKey === field.tabKey);
        if (at < 0) ordered.push(field);
        else ordered.splice(at + 1, 0, field);
    }
    for (const [index, field] of ordered.entries()) {
        const sortOrder = (index + 1) * 10;
        if (field.sortOrder !== sortOrder) await tx.formFieldDefinition.update({ where: { id: field.id }, data: { sortOrder } });
    }
}

/** Start-up wrapper: a seeding failure (e.g. a concurrent instance inserted first) must not stop the API. */
export async function seedFormConfigsSafely(): Promise<void> {
    try {
        await ensureFormConfigsSeeded();
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Form configuration seeding skipped');
    }
}
