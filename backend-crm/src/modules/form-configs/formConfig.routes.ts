import { Router } from 'express';
import { authenticate, requireAdmin, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { formConfigController } from './formConfig.controller.js';
import {
    categoryKeyParamSchema,
    fieldIdParamSchema,
    moduleParamSchema,
    sharedFieldIdParamSchema,
    moduleSettingParamSchema,
    optionIdParamSchema,
    sectionParamSchema,
} from './formConfig.validator.js';

/**
 * /api/form-configs
 *   GET    /                                          ?includeInactive  → FormConfigsPayload (any signed-in user)
 *   ── Customization admin area only (SEC-10), except: ──
 *        PATCH /options/:optionId also lets the Automation area change the rule keys of an option's meta (ratingRule,
 *        closesLead, opportunityStages, noFollowUp: the Rating & Response Rules pages) and nothing else (else 403);
 *        PUT /modules/:module/settings/:settingKey needs the setting's own area (MODULE_SETTING_AREAS: leads
 *        ratingNewLead → Automation, convertSections → Customization, activities calendarSync / bookingLinks /
 *        emailLogging → Channels and integrations; else 403)
 *   POST   /categories                                { label, module, description?, options? }  (key derived from the label)
 *   PATCH  /categories/:categoryKey                   { label?, description?, module? }  (an admin-created dropdown's key follows its label)
 *   DELETE /categories/:categoryKey                   hard delete (admin-created only; removes its options + linked custom fields)
 *   POST   /categories/:categoryKey/options           { value, meta? }   (the option's name is its value)
 *   PUT    /categories/:categoryKey/options/reorder   { optionIds }
 *   PATCH  /options/:optionId                         { label?, meta?, isDefault? }  (a rename renames the stored value; records and filters follow; system options: no rename)
 *   DELETE /options/:optionId                         permanent delete; blocked for system options
 *   POST   /fields                                    field added in the builder (key = its label in snake_case, e.g. po_number)
 *   PATCH  /fields/:fieldId                           (core-locked: can't hide / un-require; a custom field's key follows its label)
 *   DELETE /fields/:fieldId                           permanent delete of a custom field; blocked for built-in fields
 *                                                     (a shared field's copy: takes it off that form only)
 *   POST   /shared-fields                             { label, fieldType, placeholder?, hint?, defaultValue?, dropdownCategoryKey? | newOptions?,
 *                                                       validationRules? }  shared field (CRM-471); placed with POST /fields { sharedFieldId }
 *   POST   /fields/:fieldId/make-shared               { fieldIds? } the field and the same field of other forms (all, or the copies
 *                                                     picked) become one shared field; a built-in field links its built-in copies (CRM-535).
 *                                                     When a shared field already has the key, they join it instead (CRM-549)
 *   POST   /shared-fields/:sharedFieldId/unshare      { keepFieldId, others: 'keep' | 'remove' } ends it (CRM-536)
 *   POST   /shared-fields/:sharedFieldId/detach       { fieldIds } unshares it from those forms only; they keep the field as their
 *                                                     own, the rest stay shared (ends it when under two forms are left, CRM-549)
 *   DELETE /shared-fields/:sharedFieldId              deletes it and takes it off every form (records keep their values)
 *   PUT    /modules/:module/fields/reorder            { fieldIds }
 *   PATCH  /modules/:module/sections/:sectionKey      { sectionLabel }
 *   PUT    /modules/:module/settings/:settingKey      { value }  module setting, e.g. leads/ratingNewLead { hot, warm }
 *
 * Option `meta` is free-form except `ratingRule` (Customer Response options), `closesLead` (Status options) and
 * `quoteStageRule` (Quote Stage options, CRM-239), which are validated: docs/lead-rating-rules.md.
 *
 * Deletes are permanent: a deleted built-in field stays a hidden tombstone and is never restored.
 */
const router = Router();
router.use(authenticate);

router.get('/', formConfigController.getAll);

/** Dropdowns, fields and sections: the Customization admin area (SEC-10). */
const admin = requireAdminArea('customization');
/** Option edits: Customization, or Automation for the rule keys of an option's meta only (checked by the service). */
const optionEditors = requireAdminArea('customization', 'automation');

router.post('/categories', admin, formConfigController.createCategory);
router.patch('/categories/:categoryKey', admin, validateRequest({ params: categoryKeyParamSchema }), formConfigController.updateCategory);
router.delete('/categories/:categoryKey', admin, validateRequest({ params: categoryKeyParamSchema }), formConfigController.deleteCategory);
router.post('/categories/:categoryKey/options', admin, validateRequest({ params: categoryKeyParamSchema }), formConfigController.addOption);
router.put(
    '/categories/:categoryKey/options/reorder',
    admin,
    validateRequest({ params: categoryKeyParamSchema }),
    formConfigController.reorderOptions,
);
router.patch('/options/:optionId', optionEditors, validateRequest({ params: optionIdParamSchema }), formConfigController.updateOption);
router.delete('/options/:optionId', admin, validateRequest({ params: optionIdParamSchema }), formConfigController.deleteOption);

router.post('/fields', admin, formConfigController.createField);
router.patch('/fields/:fieldId', admin, validateRequest({ params: fieldIdParamSchema }), formConfigController.updateField);
router.delete('/fields/:fieldId', admin, validateRequest({ params: fieldIdParamSchema }), formConfigController.deleteField);
router.post('/fields/:fieldId/make-shared', admin, validateRequest({ params: fieldIdParamSchema }), formConfigController.makeFieldShared);
router.post('/shared-fields', admin, formConfigController.createSharedField);
router.post('/shared-fields/:sharedFieldId/unshare', admin, validateRequest({ params: sharedFieldIdParamSchema }), formConfigController.unshareField);
router.post('/shared-fields/:sharedFieldId/detach', admin, validateRequest({ params: sharedFieldIdParamSchema }), formConfigController.detachSharedField);
router.delete('/shared-fields/:sharedFieldId', admin, validateRequest({ params: sharedFieldIdParamSchema }), formConfigController.deleteSharedField);
router.put('/modules/:module/fields/reorder', admin, validateRequest({ params: moduleParamSchema }), formConfigController.reorderFields);
router.put('/modules/:module/fields/convert-order', admin, validateRequest({ params: moduleParamSchema }), formConfigController.reorderConvertFields);
router.patch('/modules/:module/sections/:sectionKey', admin, validateRequest({ params: sectionParamSchema }), formConfigController.renameSection);
router.put('/modules/:module/settings/:settingKey', requireAdmin, validateRequest({ params: moduleSettingParamSchema }), formConfigController.updateModuleSetting);

export default router;
