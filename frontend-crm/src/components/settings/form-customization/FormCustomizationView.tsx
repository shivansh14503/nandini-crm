'use client';

import React, { useCallback, useMemo, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Tooltip, Typography } from '@mui/material';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import ViewQuiltOutlinedIcon from '@mui/icons-material/ViewQuiltOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import PublicOutlinedIcon from '@mui/icons-material/PublicOutlined';
import ViewSidebarOutlinedIcon from '@mui/icons-material/ViewSidebarOutlined';
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined';
import RuleRoundedIcon from '@mui/icons-material/RuleRounded';
import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { AppToast } from '@/components/common/AppToast';
import { FormFieldsSkeleton } from '@/components/common/skeletons';
import { EntityDetailDrawer } from '@/components/common/Drawer';
import { AuditTrailTimeline } from '@/components/common/Drawer/AuditTrailTimeline';
import { useAuth } from '@/context/AuthContext';
import { auditLogKeys } from '@/hooks/queries/useAuditLogs';
import { FormStickyFooter } from '@/components/forms/FormStickyFooter';
import { FormConfigsOverrideContext, useFormConfigsQuery } from '@/hooks/queries/useFormConfigs';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import { CRM_MODULE_KEYS, moduleGroupOf, moduleNavLabel, type CrmModuleKey } from '@/types/formConfig.types';
import { modulesTouchedBy, tabsTouchedBy, viewsTouchedForModule } from './configDraft';
import { CONVERT_ICON, GROUP_ICONS, MODULE_ICONS, ModuleHierarchySelector } from './ModuleHierarchySelector';
import { CONVERT_RECORDS, CONVERT_TINT, ConvertLeadFieldsPanel, convertFieldKeys, isConvertModule } from './ConvertLeadFieldsPanel';
import { convertShownFields } from '@/utils/convertLeadFields';
import { EmptyState, PillTabs, surfaceSx, errorMessage, primaryButtonSx, secondaryButtonSx } from './builderUi';
import { ConfigDraftActionsContext, ConfigDraftChangesContext, changedIds, useConfigDraft } from './useConfigDraft';
import { DropdownManagerPanel, categoriesForModule } from './DropdownManagerPanel';
import { FormFieldsBuilderPanel } from './FormFieldsBuilderPanel';
import { FormLivePreviewPanel } from './FormLivePreviewPanel';
import { RatingRulesPanel } from './RatingRulesPanel';
import { RenewalRulesPanel } from './RenewalRulesPanel';
import { SubmodulesPanel } from './SubmodulesPanel';
import { BulkActionsPanel } from './BulkActionsPanel';
import { BULK_ACTION_FORMS, BULK_ACTIONS_SETTING, orderedBulkActions } from '@/config/bulkActions.config';
import PlaylistAddCheckRoundedIcon from '@mui/icons-material/PlaylistAddCheckRounded';
import { FieldRulesPanel } from './FieldRulesPanel';
import { FIELD_RULES_SETTING_KEY } from '@/lib/conditions/fieldRules';
import { storedModuleFieldRules } from '@/utils/fieldRules';
import { entityOfForm, orderedSubmodules, SUB_OPPORTUNITY_SUBMODULES_SETTING, SUBMODULES_SETTING } from '@/config/relatedModules.config';
import { ResponseRulesPanel } from './ResponseRulesPanel';
import { opportunityResponseConfig } from '@/utils/opportunityResponseRules';
import { leadRatingConfig } from '@/utils/leadRating';
import LocalFireDepartmentOutlinedIcon from '@mui/icons-material/LocalFireDepartmentOutlined';
import { hasAdminArea } from '@/utils/adminRoles';
import { CodedFieldDefaultsProvider, type CodedFieldDefaultsMap } from '@/context/CodedFieldDefaultsContext';
import { CodedDefaultsHarvester } from './CodedDefaultsHarvester';
import { DrawerLayoutPanel } from './drawer-layout/DrawerLayoutPanel';
import { DRAWER_LAYOUT_MODULES, type DrawerFormModule } from '@/lib/drawer-layout';
import { useLeaveGuard } from '../useLeaveGuard';
import { CONTRACT_RENEWAL_SETTING } from '@/utils/contractRenewal';

const NO_CODED_DEFAULTS: CodedFieldDefaultsMap = {};

type BuilderView = 'dropdowns' | 'fields' | 'fieldRules' | 'rules' | 'preview' | 'drawer' | 'submodules' | 'bulkActions';
const BUILDER_VIEWS: readonly BuilderView[] = ['dropdowns', 'fields', 'fieldRules', 'rules', 'preview', 'drawer', 'submodules', 'bulkActions'];

/**
 * `?module=leads&view=rules` (admin home and search links, ROUTES.FORM_CUSTOMIZATION_FOR): the form and view to open
 * first. `rulesOnly`: the admin may change only the rules (Automation without Customization), so a plain link opens
 * the Leads Rating Rules.
 */
function initialSelection(params: URLSearchParams | null, rulesOnly = false): { module: CrmModuleKey | null; view: BuilderView; rulesScope: boolean } {
    const moduleKey = params?.get('module') ?? '';
    const view = params?.get('view') ?? '';
    const rulesScope = params?.get('scope') === 'rules';
    if (rulesOnly && !moduleKey && !view) return { module: 'leads', view: 'rules', rulesScope };
    const picked = (CRM_MODULE_KEYS as readonly string[]).includes(moduleKey) ? (moduleKey as CrmModuleKey) : null;
    // The rules scope lists only the forms with rules: a link naming another form opens the Leads Rating Rules.
    if (rulesScope && !(picked && RULES_MODULES.includes(picked))) return { module: 'leads', view: 'rules', rulesScope };
    return { module: picked, view: (BUILDER_VIEWS as readonly string[]).includes(view) ? (view as BuilderView) : 'dropdowns', rulesScope };
}

/**
 * The forms that have rules: Leads (Rating Rules: Hot / Warm / Cold from Customer Response and Status), Opportunities
 * (Response Rules: which Customer Responses each Sales Stage offers) and Contracts (Renewal Rules: days before the End
 * Date the Renewal Reminder falls, CRM-463). Admin › Rating & Response Rules (`?scope=rules`, ROUTES.RATING_RULES_FOR)
 * lists only these.
 */
export const RULES_MODULES: readonly CrmModuleKey[] = ['leads', 'opportunities', 'contracts'];

/** Forms whose record side drawer an admin can lay out (Drawer Layout tab). */
const isDrawerLayoutModule = (m: CrmModuleKey | null): m is DrawerFormModule => Boolean(m && (DRAWER_LAYOUT_MODULES as readonly string[]).includes(m));

const LEAVE_DRAWER_MESSAGE = 'You have unsaved drawer layout changes. Leave without saving them?';

const VIEWS = [
    { key: 'dropdowns' as const, label: 'Dropdowns', icon: <ListAltOutlinedIcon sx={{ fontSize: 17 }} /> },
    { key: 'fields' as const, label: 'Form Fields & Sections', icon: <ViewQuiltOutlinedIcon sx={{ fontSize: 17 }} /> },
    // Fields defined once and placed on several forms (CRM-471), listed the same on every form.
    // When an option is picked, show / hide / require fields, fill one in, limit a dropdown or check a value (CRM-407).
    { key: 'fieldRules' as const, label: 'Field Rules', icon: <RuleRoundedIcon sx={{ fontSize: 17 }} /> },
    // Leads: how a lead's Rating (Hot / Warm / Cold) is worked out ("Rating Rules"). Opportunities: which Customer
    // Responses each Sales Stage offers ("Response Rules").
    { key: 'rules' as const, label: 'Rating Rules', icon: <LocalFireDepartmentOutlinedIcon sx={{ fontSize: 17 }} /> },
    { key: 'preview' as const, label: 'Live Preview', icon: <VisibilityOutlinedIcon sx={{ fontSize: 17 }} /> },
    // What the record's side drawer shows (header, badges, each tab's sections); saved on its own, not with the form draft.
    { key: 'drawer' as const, label: 'Drawer Layout', icon: <ViewSidebarOutlinedIcon sx={{ fontSize: 17 }} /> },
    // Which related submodules the record's detail view sidebar lists (forms with a detail view only).
    { key: 'submodules' as const, label: 'Submodules', icon: <AccountTreeOutlinedIcon sx={{ fontSize: 17 }} /> },
    // Which actions the list's Bulk action menu offers, in what order, and the Bulk update dialog's fields (CRM-468).
    { key: 'bulkActions' as const, label: 'Bulk Actions', icon: <PlaylistAddCheckRoundedIcon sx={{ fontSize: 17 }} /> },
];

/**
 * Form Customization: per-module dropdown options, form fields / sections and a live preview. Edits are staged
 * in a draft (shown everywhere on this page, the Live Preview included) and applied for all users on "Save changes".
 * Dropdowns, fields, the drawer layout and Convert Lead need the Customization admin area; the Rating and Response
 * Rules need Automation (SEC-10). Everything else is read-only for the admin.
 */
export function FormCustomizationView() {
    const { user } = useAuth();
    const canEdit = hasAdminArea(user, 'customization');
    const canEditRules = hasAdminArea(user, 'automation');
    const canSave = canEdit || canEditRules;
    /** The form-configs audit trail is readable with Customization (or Monitoring, every trail). */
    const canSeeActivity = hasAdminArea(user, ['customization', 'monitoring']);
    const { data: savedConfigs, isLoading, isFetching, error, refetch } = useFormConfigsQuery();
    const { draft: configs, ops, dirty, saving, actions, save, discard } = useConfigDraft(savedConfigs, refetch);
    const changed = useMemo(() => changedIds(ops), [ops]);
    const [discardOpen, setDiscardOpen] = useState(false);
    /** The Drawer Layout builder has unsaved edits (they are saved separately from the form draft). */
    const [drawerDirty, setDrawerDirty] = useState(false);
    /** On the Opportunities form, whose drawer the Drawer Layout tab designs: the opportunity's or a sub-opportunity's (CRM-622). */
    const [opportunityDrawer, setOpportunityDrawer] = useState<'opportunities' | 'sub-opportunities'>('opportunities');
    // Form Builder › Opportunities › Submodules sets the opportunity's sidebar or its sub-opportunities' (CRM-660).
    const [opportunitySubmodules, setOpportunitySubmodules] = useState<'opportunity' | 'sub-opportunity'>('opportunity');
    useLeaveGuard(dirty || drawerDirty, 'You have unsaved form customization changes. Leave without saving?');

    // Reads useSearchParams: the page renders this view inside a Suspense boundary.
    const params = useSearchParams();
    const [initial] = useState(() => initialSelection(params, canEditRules && !canEdit));
    /** No form is open until the admin picks one in the selector (or a link names one). */
    const [module, setModule] = useState<CrmModuleKey | null>(initial.module);
    /**
     * Convert Lead is open: not a module of its own, but the contact, organization and opportunity fields the Convert Lead
     * form collects (`module` is the record shown). Their settings are those forms' own.
     */
    const [convert, setConvert] = useState(false);
    const [selectedView, setView] = useState<BuilderView>(initial.view);
    /** Opened from Rating & Response Rules: the selector lists only the forms with rules, until the admin asks for all. */
    const [rulesScope, setRulesScope] = useState(initial.rulesScope);
    /** Placeholders / hints the selected module's form codes for its built-in fields (prefill the field editor). */
    const [coded, setCoded] = useState<{ module: CrmModuleKey | null; defaults: CodedFieldDefaultsMap }>({ module: null, defaults: NO_CODED_DEFAULTS });
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' | 'info' | 'warning' }>({
        open: false,
        message: '',
        severity: 'success',
    });
    const notify = useCallback(
        (message: string, severity: 'success' | 'error' | 'info' | 'warning' = 'success') => setToast({ open: true, message, severity }),
        [],
    );

    const queryClient = useQueryClient();
    /** The admin audit trail drawer starts collapsed to its bookmark on the right edge. */
    const [isDrawerCollapsed, setIsDrawerCollapsed] = useState(true);

    const handleSave = async () => {
        try {
            const count = await save();
            notify(`${count} change${count === 1 ? '' : 's'} saved — forms and dropdowns are updated for all users`, 'success');
        } catch (err) {
            notify(errorMessage(err), 'error');
        } finally {
            // Even a partly failed save may have applied (and audited) some changes.
            void queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
        }
    };

    const fieldCounts = useMemo(
        () => Object.fromEntries(CRM_MODULE_KEYS.map((key) => [key, configs?.fieldsByModule[key]?.filter((f) => f.isActive).length ?? 0])),
        [configs],
    ) as Record<CrmModuleKey, number>;
    const unsavedModules = useMemo(
        () => (configs && savedConfigs ? modulesTouchedBy(ops, savedConfigs, configs) : new Set<CrmModuleKey>()),
        [ops, savedConfigs, configs],
    );
    /** Which views and form tabs of the selected module have unsaved changes (orange dots). */
    const viewsTouched = useMemo(
        () =>
            configs && savedConfigs && module ? viewsTouchedForModule(ops, savedConfigs, configs, module) : { dropdowns: false, fields: false },
        [ops, savedConfigs, configs, module],
    );
    const unsavedTabs = useMemo(
        () => (configs && savedConfigs && module ? tabsTouchedBy(ops, savedConfigs, configs, module) : new Set<string>()),
        [ops, savedConfigs, configs, module],
    );
    const dropdownCount = useMemo(
        () => (configs && module ? categoriesForModule(configs, module, convert && isConvertModule(module)).length : 0),
        [configs, module, convert],
    );
    /** Active Convert Lead fields per record (what the Convert Lead form collects from each form). */
    const convertCounts = useMemo(
        () =>
            Object.fromEntries(
                CONVERT_RECORDS.map(({ module: m }) => [m, configs ? convertFieldKeys(m, configs).size : 0]),
            ) as Record<(typeof CONVERT_RECORDS)[number]['module'], number>,
        [configs],
    );
    const convertTotal = CONVERT_RECORDS.reduce((sum, r) => sum + convertCounts[r.module], 0);
    const convertUnsaved = CONVERT_RECORDS.some((r) => unsavedModules.has(r.module));
    const group = module ? (convert ? moduleGroupOf('leads') : moduleGroupOf(module)) : null;
    /** Leaving the Drawer Layout builder drops its unsaved edits: ask first. */
    const leaveDrawerOk = () => !drawerDirty || window.confirm(LEAVE_DRAWER_MESSAGE);
    const openModule = (next: CrmModuleKey) => {
        if (next !== module && !leaveDrawerOk()) return;
        setConvert(false);
        setModule(next);
    };
    const openConvert = () => {
        if (!leaveDrawerOk()) return;
        setConvert(true);
        if (!isConvertModule(module)) setModule(CONVERT_RECORDS[0].module);
    };
    const fieldsCountOf = (m: CrmModuleKey) => (convert && isConvertModule(m) ? convertCounts[m] : fieldCounts[m]);
    const showRules = Boolean(module && RULES_MODULES.includes(module)) && !convert;
    const rulesLabel = module === 'opportunities' ? 'Response Rules' : module === 'contracts' ? 'Renewal Rules' : 'Rating Rules';
    // Rules edits: the meta of the options the tab sets (leads: Customer Response / Status, plus the new-lead limits;
    // opportunities: Customer Response).
    const rulesTouched = useMemo(() => {
        if (!showRules || !configs) return false;
        if (module === 'contracts') return ops.some((op) => op.kind === 'setModuleSetting' && op.module === 'contracts' && op.key === CONTRACT_RENEWAL_SETTING);
        const ruleOptions =
            module === 'opportunities'
                ? (opportunityResponseConfig(configs).responseCategory?.options ?? [])
                : (() => {
                      const { responseCategory, statusCategory } = leadRatingConfig(configs);
                      return [...(responseCategory?.options ?? []), ...(statusCategory?.options ?? [])];
                  })();
        const ruleOptionIds = new Set(ruleOptions.map((o) => o.id));
        return ops.some(
            (op) =>
                (module === 'leads' && op.kind === 'setModuleSetting' && op.module === 'leads') ||
                (op.kind === 'updateOption' && op.payload.meta !== undefined && ruleOptionIds.has(op.optionId)),
        );
    }, [showRules, module, configs, ops]);
    // The Rating Rules tab belongs to Leads: on any other form it shows Dropdowns instead.
    const showDrawer = isDrawerLayoutModule(module) && !convert;
    /** The detail view whose sidebar the Submodules tab sets (forms without a detail view have no such tab). */
    const submodulesEntity = module && !convert ? entityOfForm(module) : null;
    const submodulesTouched = ops.some(
        (op) => op.kind === 'setModuleSetting' && op.module === module && (op.key === SUBMODULES_SETTING || op.key === SUB_OPPORTUNITY_SUBMODULES_SETTING),
    );
    /** Forms whose list has a Bulk action menu (not Convert Lead). */
    const showBulkActions = Boolean(module && !convert && BULK_ACTION_FORMS.includes(module));
    const bulkActionsTouched = ops.some((op) => op.kind === 'setModuleSetting' && op.module === module && op.key === BULK_ACTIONS_SETTING);
    const fieldRulesTouched = ops.some((op) => op.kind === 'setModuleSetting' && op.module === module && op.key === FIELD_RULES_SETTING_KEY);
    const shownSubmodules = useMemo(
        () => (submodulesEntity && configs ? orderedSubmodules(submodulesEntity, configs).filter((s) => s.shown).length : undefined),
        [submodulesEntity, configs],
    );
    // Rating Rules, Drawer Layout and Submodules exist only on some forms: elsewhere the page shows Dropdowns instead.
    const view: BuilderView =
        (selectedView === 'rules' && !showRules) ||
        (selectedView === 'drawer' && !showDrawer) ||
        (selectedView === 'submodules' && !submodulesEntity) ||
        (selectedView === 'bulkActions' && !showBulkActions) ||
        (selectedView === 'fieldRules' && convert)
            ? 'dropdowns'
            : selectedView;
    const changeView = (next: BuilderView) => {
        if (view === 'drawer' && next !== 'drawer' && !leaveDrawerOk()) return;
        setView(next);
    };
    const viewItems = VIEWS.filter(
        (v) => (v.key !== 'rules' || showRules) && (v.key !== 'drawer' || showDrawer) && (v.key !== 'submodules' || submodulesEntity) && (v.key !== 'bulkActions' || showBulkActions) && (v.key !== 'fieldRules' || !convert),
    ).map((v) => ({
        ...v,
        label: v.key === 'rules' ? rulesLabel : v.label,
        count:
            !configs || !module
                ? undefined
                : v.key === 'dropdowns'
                  ? dropdownCount
                  : v.key === 'fields'
                    ? fieldsCountOf(module)
                    : v.key === 'submodules'
                      ? shownSubmodules
                      : v.key === 'bulkActions'
                        ? orderedBulkActions(module, configs).filter((a) => a.shown).length
                        : v.key === 'fieldRules'
                          ? storedModuleFieldRules(configs, module).length
                          : undefined,
        hasUnsaved:
            v.key === 'dropdowns'
                ? viewsTouched.dropdowns
                : v.key === 'fields'
                  ? viewsTouched.fields
                  : v.key === 'rules'
                    ? rulesTouched
                    : v.key === 'submodules'
                      ? submodulesTouched
                      : v.key === 'bulkActions'
                        ? bulkActionsTouched
                        : v.key === 'fieldRules'
                          ? fieldRulesTouched
                          : false,
        unsavedTooltip:
            v.key === 'dropdowns'
                ? 'Unsaved dropdown changes on this form'
                : v.key === 'rules'
                  ? `Unsaved ${rulesLabel} changes`
                  : v.key === 'submodules'
                    ? 'Unsaved submodule changes on this form'
                    : v.key === 'bulkActions'
                      ? 'Unsaved bulk action changes on this form'
                      : v.key === 'fieldRules'
                        ? 'Unsaved field rule changes on this form'
                        : 'Unsaved field, section or tab changes on this form',
    }));

    return (
        // The page's AdminPageShell gives the breadcrumbs and the side gutters.
        <Box sx={{ pb: canSave ? 8 : 0, width: '100%' }}>

            {/* ── Header ── */}
            <Box sx={{ ...surfaceSx, mb: 2, overflow: 'hidden' }}>
                <Box sx={{ px: { xs: 2, md: 3 }, py: 2.25, display: 'flex', alignItems: 'flex-start', flexWrap: { xs: 'wrap', sm: 'nowrap' }, gap: 1.5 }}>
                    <Box
                        sx={{
                            width: 40,
                            height: 40,
                            borderRadius: '10px',
                            backgroundColor: 'var(--mui-palette-primary-soft)',
                            border: '1px solid var(--mui-palette-primary-softBorder)',
                            color: 'var(--crm-text-blue-600)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                        }}
                    >
                        <TuneOutlinedIcon />
                    </Box>
                    {/* Phones: the text keeps the row beside the icon and the button wraps below it. */}
                    <Box sx={{ minWidth: { xs: 'calc(100% - 52px)', sm: 0 }, flex: 1 }}>
                        <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.15rem', color: 'var(--crm-slate-900)' }}>
                            Form & Dropdown Customization
                        </Typography>
                        <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25 }}>
                            Manage dropdown options and customize the fields of every CRM module. Changes show in the Live Preview straight away and reach every user&apos;s forms when you click Save changes.
                        </Typography>
                    </Box>
                    {canSeeActivity && (
                        <Button
                            variant="outlined"
                            size="small"
                            startIcon={<HistoryOutlinedIcon sx={{ fontSize: 16 }} />}
                            onClick={() => setIsDrawerCollapsed(false)}
                            sx={{ ...secondaryButtonSx, flexShrink: 0, whiteSpace: 'nowrap', ml: { xs: '52px', sm: 0 } }}
                        >
                            Activity / Changes
                        </Button>
                    )}
                </Box>
                <Box sx={{ px: { xs: 2, md: 3 }, py: 1.5, backgroundColor: 'var(--mui-palette-background-subtle)', borderTop: '1px solid var(--mui-palette-border-main)' }}>
                    <ModuleHierarchySelector
                        value={module}
                        onChange={openModule}
                        fieldCounts={configs ? fieldCounts : {}}
                        unsaved={unsavedModules}
                        convert={{ active: convert, onSelect: openConvert, fieldCount: configs ? convertTotal : undefined, hasUnsaved: convertUnsaved }}
                        only={rulesScope ? RULES_MODULES : undefined}
                    />
                    {rulesScope && (
                        <Box sx={{ mt: 1.25, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                            <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', minWidth: 0, flex: '1 1 240px' }}>
                                Showing only the forms with rating and response rules. Every other form is in the Form Builder.
                            </Typography>
                            <Button
                                variant="outlined"
                                size="small"
                                onClick={() => setRulesScope(false)}
                                sx={{ ...secondaryButtonSx, flexShrink: 0, whiteSpace: 'nowrap', minHeight: 32 }}
                            >
                                Show all forms
                            </Button>
                        </Box>
                    )}
                </Box>
            </Box>

            {!canEdit && (
                <Alert severity="info" sx={{ mb: 2, borderRadius: '8px' }}>
                    {canEditRules
                        ? 'You can change the Rating Rules (Leads) and Response Rules (Opportunities). Forms, dropdowns and drawer layouts are read-only: changing them needs the Customization admin area.'
                        : 'You can review the configuration, but changing forms and dropdowns needs the Customization admin area.'}
                </Alert>
            )}

            {/* ── Active form context + view switcher (only once a form is picked) ── */}
            {module && group && (
                <Box sx={{ mb: 2, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap' }}>
                    <Box
                        aria-live="polite"
                        sx={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 0.75,
                            px: 1.25,
                            py: 0.6,
                            borderRadius: '8px',
                            border: `1px ${convert ? 'dashed' : 'solid'} ${convert ? CONVERT_TINT.border : 'var(--mui-palette-border-main)'}`,
                            backgroundColor: convert ? CONVERT_TINT.soft : 'var(--mui-palette-background-paper)',
                            minWidth: 0,
                            flexWrap: 'wrap',
                        }}
                    >
                        <Box component="span" sx={{ display: 'flex', color: 'var(--mui-palette-text-secondary)' }}>
                            {GROUP_ICONS[group.key]}
                        </Box>
                        <Typography component="span" sx={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)' }}>
                            {group.label}
                        </Typography>
                        <ChevronRightRoundedIcon sx={{ fontSize: 16, color: 'var(--crm-slate-300)' }} />
                        <Box component="span" sx={{ display: 'flex', color: convert ? CONVERT_TINT.text : 'var(--crm-text-blue-600)' }}>
                            {convert ? CONVERT_ICON : MODULE_ICONS[module]}
                        </Box>
                        <Typography component="span" sx={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                            {convert ? 'Convert Lead' : moduleNavLabel(module)}
                        </Typography>
                        {convert && (
                            <>
                                <ChevronRightRoundedIcon sx={{ fontSize: 16, color: 'var(--crm-slate-300)' }} />
                                <Typography component="span" sx={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                                    {CONVERT_RECORDS.find((r) => r.module === module)?.label ?? moduleNavLabel(module)}
                                </Typography>
                            </>
                        )}
                        {configs && (
                            <Typography component="span" sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)', ml: 0.5 }}>
                                {dropdownCount} Dropdown{dropdownCount === 1 ? '' : 's'} • {fieldsCountOf(module)} Field{fieldsCountOf(module) === 1 ? '' : 's'}
                            </Typography>
                        )}
                        {unsavedModules.has(module) && (
                            <Box component="span" title="Unsaved changes on this form" sx={{ width: 7, height: 7, borderRadius: '50%', backgroundColor: '#f59e0b', boxShadow: '0 0 0 2px var(--crm-amber-100)', ml: 0.25 }} />
                        )}
                    </Box>
                    {/* Live Preview sits apart, in its own bar at the far right of the row (CRM-550). */}
                    <Box sx={{ flex: '1 1 auto', minWidth: 0, maxWidth: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap' }}>
                        <PillTabs items={viewItems.filter((v) => v.key !== 'preview')} value={view} onChange={changeView} />
                        <PillTabs items={viewItems.filter((v) => v.key === 'preview')} value={view} onChange={changeView} sx={{ ml: 'auto' }} />
                    </Box>
                </Box>
            )}

            {isLoading && (
                <Box role="status" aria-label="Loading form settings" sx={{ ...surfaceSx, p: { xs: 2, md: 3 } }}>
                    <FormFieldsSkeleton fields={12} />
                </Box>
            )}

            {error && !configs && (
                <Alert
                    severity="error"
                    sx={{ borderRadius: '8px' }}
                    action={
                        <Button color="inherit" size="small" onClick={() => void refetch()}>
                            Retry
                        </Button>
                    }
                >
                    Couldn&apos;t load the form configuration: {errorMessage(error)}
                </Alert>
            )}

            {/* A failed background refetch keeps the loaded configuration: the editor (and the draft) stay, with this warning. */}
            {error && configs && (
                <Alert
                    severity="warning"
                    sx={{ mb: 2, borderRadius: '8px', fontSize: '0.8rem', alignItems: 'center' }}
                    action={
                        <Button size="small" variant="outlined" sx={secondaryButtonSx} onClick={() => void refetch()} disabled={isFetching}>
                            Try again
                        </Button>
                    }
                >
                    Could not refresh the form configuration. Showing the last loaded settings.
                </Alert>
            )}

            {!module && !isLoading && (!error || configs) && (
                <Box sx={surfaceSx}>
                    <EmptyState
                        icon={<ViewQuiltOutlinedIcon sx={{ fontSize: 36 }} />}
                        title="Select a CRM form above to customize"
                        description="Choose any module from Sales, Support, Inventory, or All above to manage its dropdown options, sections and fields."
                    />
                </Box>
            )}

            {configs && module && (
                <CodedFieldDefaultsProvider value={coded.module === module ? coded.defaults : NO_CODED_DEFAULTS}>
                    <FormConfigsOverrideContext.Provider value={configs}>
                        <ConfigDraftActionsContext.Provider value={actions}>
                            <ConfigDraftChangesContext.Provider value={changed}>
                                {convert && isConvertModule(module) ? (
                                    // Tinted frame: Convert Lead is not a form of its own, it collects fields of the three forms below.
                                    <Box
                                        sx={{
                                            p: { xs: 1.25, md: 1.75 },
                                            borderRadius: '14px',
                                            border: `1px dashed ${CONVERT_TINT.border}`,
                                            backgroundColor: CONVERT_TINT.soft,
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: 1.5,
                                        }}
                                    >
                                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap' }}>
                                            <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-700)', maxWidth: 640 }}>
                                                <strong style={{ color: CONVERT_TINT.text }}>Convert Lead</strong> creates a contact, an organization and an opportunity from a
                                                lead. It uses each form&apos;s own fields and settings, so pick a record to configure what Convert Lead shows for it.
                                            </Typography>
                                            <PillTabs
                                                items={CONVERT_RECORDS.map((r) => ({
                                                    key: r.module,
                                                    label: r.label,
                                                    count: convertCounts[r.module],
                                                    hasUnsaved: unsavedModules.has(r.module),
                                                    unsavedTooltip: `Unsaved changes on the ${r.label} form`,
                                                }))}
                                                value={module}
                                                onChange={setModule}
                                            />
                                        </Box>
                                        {view === 'dropdowns' && <DropdownManagerPanel module={module} configs={configs} canEdit={canEdit && !saving} notify={notify} convert />}
                                        {view === 'fields' && <ConvertLeadFieldsPanel module={module} configs={configs} canEdit={canEdit && !saving} notify={notify} />}
                                        {view === 'preview' && (
                                            <FormLivePreviewPanel
                                                module={module}
                                                configs={configs}
                                                unsavedCount={ops.length}
                                                onlyFields={convertShownFields(configs, module)}
                                                gridLabel={CONVERT_RECORDS.find((r) => r.module === module)?.label}
                                            />
                                        )}
                                    </Box>
                                ) : (
                                    <>
                                        {view === 'dropdowns' && <DropdownManagerPanel module={module} configs={configs} canEdit={canEdit && !saving} notify={notify} />}
                                        {view === 'fields' && <FormFieldsBuilderPanel module={module} configs={configs} canEdit={canEdit && !saving} notify={notify} unsavedTabs={unsavedTabs} />}
                                        {view === 'fieldRules' && <FieldRulesPanel module={module} configs={configs} canEdit={canEdit && !saving} notify={notify} />}
                                        {view === 'rules' && showRules && module === 'opportunities' && (
                                            <ResponseRulesPanel configs={configs} canEdit={canEditRules && !saving} notify={notify} onManageOptions={() => setView('dropdowns')} />
                                        )}
                                        {view === 'rules' && showRules && module === 'leads' && (
                                            <RatingRulesPanel configs={configs} canEdit={canEditRules && !saving} notify={notify} onManageOptions={() => setView('dropdowns')} />
                                        )}
                                        {view === 'rules' && showRules && module === 'contracts' && (
                                            <RenewalRulesPanel configs={configs} canEdit={canEditRules && !saving} notify={notify} />
                                        )}
                                        {view === 'preview' && <FormLivePreviewPanel module={module} configs={configs} unsavedCount={ops.length} unsavedTabs={unsavedTabs} />}
                                        {view === 'drawer' && module === 'opportunities' && savedConfigs && (
                                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                                                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>Drawer of</Typography>
                                                <PillTabs
                                                    items={[
                                                        { key: 'opportunities' as const, label: 'Opportunities' },
                                                        { key: 'sub-opportunities' as const, label: 'Sub-opportunities' },
                                                    ]}
                                                    value={opportunityDrawer}
                                                    onChange={(next) => {
                                                        if (next !== opportunityDrawer && leaveDrawerOk()) setOpportunityDrawer(next);
                                                    }}
                                                />
                                            </Box>
                                        )}
                                        {view === 'drawer' && isDrawerLayoutModule(module) && savedConfigs && (
                                            <DrawerLayoutPanel
                                                module={module === 'opportunities' ? opportunityDrawer : module}
                                                configs={savedConfigs}
                                                canEdit={canEdit}
                                                notify={notify}
                                                formDraftDirty={dirty}
                                                onDirtyChange={setDrawerDirty}
                                            />
                                        )}
                                        {view === 'submodules' && module === 'opportunities' && (
                                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                                                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>Submodules of</Typography>
                                                <PillTabs
                                                    items={[
                                                        {
                                                            key: 'opportunity' as const,
                                                            label: 'Opportunities',
                                                            hasUnsaved: ops.some((op) => op.kind === 'setModuleSetting' && op.module === 'opportunities' && op.key === SUBMODULES_SETTING),
                                                            unsavedTooltip: 'Unsaved opportunity submodule changes',
                                                        },
                                                        {
                                                            key: 'sub-opportunity' as const,
                                                            label: 'Sub-opportunities',
                                                            hasUnsaved: ops.some((op) => op.kind === 'setModuleSetting' && op.key === SUB_OPPORTUNITY_SUBMODULES_SETTING),
                                                            unsavedTooltip: 'Unsaved sub-opportunity submodule changes',
                                                        },
                                                    ]}
                                                    value={opportunitySubmodules}
                                                    onChange={setOpportunitySubmodules}
                                                />
                                            </Box>
                                        )}
                                        {view === 'submodules' && submodulesEntity && (
                                            <SubmodulesPanel
                                                module={module}
                                                entityType={module === 'opportunities' ? opportunitySubmodules : submodulesEntity}
                                                configs={configs}
                                                canEdit={canEdit && !saving}
                                                notify={notify}
                                            />
                                        )}
                                        {view === 'bulkActions' && showBulkActions && (
                                            <BulkActionsPanel module={module} configs={configs} canEdit={canEdit && !saving} notify={notify} />
                                        )}
                                    </>
                                )}
                            </ConfigDraftChangesContext.Provider>
                        </ConfigDraftActionsContext.Provider>
                    </FormConfigsOverrideContext.Provider>
                </CodedFieldDefaultsProvider>
            )}
            {/* Hidden copy of the module's real form, read for the placeholders / hints its fields are coded with. */}
            {configs && module && (
                <CodedDefaultsHarvester key={module} module={module} onChange={(defaults) => setCoded({ module, defaults })} />
            )}

            {/* The Drawer Layout has its own Save; the form footer shows there only while form changes are unsaved. */}
            {canSave && configs && (view !== 'drawer' || dirty) && (
                <FormStickyFooter
                    onCancel={() => setDiscardOpen(true)}
                    onSave={() => void handleSave()}
                    submitting={saving}
                    saveLabel={saving ? 'Saving…' : 'Save changes'}
                    cancelLabel="Cancel"
                    saveDisabled={!dirty}
                    saveDisabledTooltip="No unsaved changes"
                    cancelDisabled={!dirty}
                    status={<DraftStatus summaries={ops.map((op) => op.summary)} saving={saving} />}
                />
            )}

            {/* Admin audit trail: who changed which form / dropdown, when, and with which role. */}
            {canSeeActivity && (
                <EntityDetailDrawer
                    open={true}
                    persistent
                    isCollapsed={isDrawerCollapsed}
                    onToggleCollapse={() => setIsDrawerCollapsed((prev) => !prev)}
                    onClose={() => setIsDrawerCollapsed(true)}
                    hideBackdrop={true}
                    showBookmark={true}
                    title="Form Customization"
                    subtitle={`${module ? moduleNavLabel(module) : 'All Modules'} • Admin Audit Trail`}
                    avatarIcon={<TuneOutlinedIcon sx={{ fontSize: 22 }} />}
                    verified={true}
                    badges={[
                        { label: user?.role || 'Admin', backgroundColor: 'var(--crm-blue-50)', color: 'var(--crm-text-blue-700)', borderColor: 'var(--mui-palette-primary-softBorder)' },
                        ...(module ? [{ label: moduleNavLabel(module), backgroundColor: 'var(--mui-palette-background-hover)', color: 'var(--crm-slate-600)', borderColor: 'var(--mui-palette-border-main)' }] : []),
                    ]}
                    // Until a form is picked, the Changes tab alone shows the audit trail across all modules.
                    tabs={
                        module
                            ? [
                                  {
                                      id: 'all-modules',
                                      label: 'All Modules',
                                      icon: <PublicOutlinedIcon sx={{ fontSize: 16 }} />,
                                      content: <AuditTrailTimeline entityType="form-configs" entityId="all" />,
                                  },
                              ]
                            : []
                    }
                    includeChangesTab={true}
                    auditEntity={{ type: 'form-configs', id: module ?? 'all' }}
                    defaultTabIndex={1}
                />
            )}

            <Dialog open={discardOpen} onClose={() => setDiscardOpen(false)} maxWidth="xs" fullWidth slotProps={{ paper: { sx: { borderRadius: '12px' } } }}>
                <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem' }}>Discard unsaved changes?</DialogTitle>
                <DialogContent>
                    <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-600)' }}>
                        {ops.length} unsaved change{ops.length === 1 ? '' : 's'} will be thrown away and the builder goes back to the saved configuration.
                    </Typography>
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <Button onClick={() => setDiscardOpen(false)} variant="outlined" sx={secondaryButtonSx}>
                        Keep Editing
                    </Button>
                    <Button
                        variant="contained"
                        sx={{ ...primaryButtonSx, background: 'linear-gradient(135deg, #dc2626 0%, #ef4444 100%)' }}
                        onClick={() => {
                            discard();
                            setDiscardOpen(false);
                            notify('Unsaved changes discarded', 'info');
                        }}
                    >
                        Discard
                    </Button>
                </DialogActions>
            </Dialog>

            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}

/** Left side of the save bar: unsaved-change count (hover for the list) or "all saved". */
function DraftStatus({ summaries, saving }: { summaries: string[]; saving: boolean }) {
    const count = summaries.length;
    const dot = (color: string) => <Box sx={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: color, flexShrink: 0 }} />;
    if (saving) {
        return (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <CircularProgress size={12} />
                <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', fontWeight: 500 }}>Saving changes…</Typography>
            </Box>
        );
    }
    if (count === 0) {
        return (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                {dot('var(--crm-green-500)')}
                <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', fontWeight: 500 }}>All changes saved</Typography>
            </Box>
        );
    }
    const shown = summaries.slice(0, 12);
    return (
        <Tooltip
            arrow
            placement="top-start"
            title={
                <Box component="ul" sx={{ m: 0, pl: 2, py: 0.5 }}>
                    {shown.map((text, i) => (
                        <li key={i} style={{ fontSize: '0.75rem' }}>
                            {text}
                        </li>
                    ))}
                    {summaries.length > shown.length && <li style={{ fontSize: '0.75rem' }}>…and {summaries.length - shown.length} more</li>}
                </Box>
            }
        >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, cursor: 'default' }}>
                {dot('var(--crm-amber-500)')}
                <Typography sx={{ fontSize: '0.78rem', color: 'var(--crm-amber-700)', fontWeight: 600 }}>
                    {count} unsaved change{count === 1 ? '' : 's'} — showing in the preview, not yet applied to the CRM
                </Typography>
            </Box>
        </Tooltip>
    );
}
