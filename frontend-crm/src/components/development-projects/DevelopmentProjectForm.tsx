'use client';

import React, { useEffect, useState } from 'react';
import { useFieldChecks } from '@/hooks/useFieldChecks';
import { useRouter } from 'next/navigation';
import { FormProvider, useWatch } from 'react-hook-form';
import IntegrationInstructionsOutlinedIcon from '@mui/icons-material/IntegrationInstructionsOutlined';
import CurrencyRupeeOutlinedIcon from '@mui/icons-material/CurrencyRupeeOutlined';
import ChecklistOutlinedIcon from '@mui/icons-material/ChecklistOutlined';
import AttachFileOutlinedIcon from '@mui/icons-material/AttachFileOutlined';
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined';
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined';
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined';
import TimelineOutlinedIcon from '@mui/icons-material/TimelineOutlined';
import { Box } from '@mui/material';

import { type BreadcrumbItem } from '../common/AppBreadcrumbs';
import { type FormTabDefinition } from '../common/Drawer';
import type { RecordAuditStamp } from '../common/Drawer/RecordAuditFooter';
import { organizationContactLookupFilters } from '@/components/common/lookup';
import { ROUTES } from '@/config/constants';
import { PdfActionsButton } from '@/components/pdf/PdfActionsButton';
import { NO_PAST_DATES } from '@/utils/pastDates';
import { useRecordReturn } from '@/hooks/useRecordReturn';
import { fmtMoney } from '@/utils/formats';
import { developmentProjectFormSchema } from '@/validations';
import {
    ADVANCE_RECEIVED_OPTIONS,
    DEV_PROJECT_ENDED_STATUSES,
    PROJECT_FILE_FIELDS,
    TALLY_RELEASES,
    balanceDue,
    toDevelopmentProjectPayload,
    type DevelopmentProjectFormData,
} from '@/types/developmentProject.types';
import type { ExtendedOrganization } from '@/types/organization.types';
import type { Contact } from '@/types/contact.types';
import { developmentProjectService } from '@/services/developmentProject.service';
import { findCrmUser } from '@/services/masterData.store';
import { useDevelopers, useDevelopmentProject } from '@/hooks/queries/useDevelopmentProjects';
import { recordSaveGate, KEEP_USER_EDITS, useRecordFormSync } from '@/components/forms/rhf';
import { useLookupSuggestions } from '@/hooks/queries/useRecordLookups';
import { useOrgContactSuggestions } from '@/components/forms/rhf/useOrgContactSuggestions';
import {
    AppToast,
    CommonFormLayout,
    FIELD_MAX_LENGTH,
    FormGrid,
    FormGridItem,
    FormSection,
    LockedField,
    LockedInputs,
    SectionCard,
    RhfAmountField,
    RhfEmailField,
    RhfFileList,
    RhfLookup,
    RhfPhoneField,
    RhfSelect,
    RhfTextField,
    useRhfForm,
} from '@/components/forms';
import { FormConfigProvider } from '@/context/FormConfigContext';
import { DynamicModuleCustomFields } from '@/components/forms/DynamicModuleCustomFields';
import { RequirementChecklistField } from './RequirementChecklistField';
import { DevProjectWorkBar } from './DevProjectWorkBar';
import { DevProjectVersionsPanel } from './DevProjectVersionsPanel';
import { DevProjectDiscussionPanel } from './DevProjectDiscussionPanel';
import { DevProjectClosingPanel, showsClosing } from './DevProjectClosingPanel';
import { DevProjectTimelinePanel } from './DevProjectTimelinePanel';

// ─── Single Source of Truth for Development Project Form Tabs ─────────────────
export const DEVELOPMENT_PROJECT_FORM_TABS: (FormTabDefinition & { id: 'overview' })[] = [
    {
        id: 'overview',
        label: 'OVERVIEW',
        icon: <IntegrationInstructionsOutlinedIcon sx={{ fontSize: 18 }} />,
    },
];

/** A blank project. */
export const DEFAULT_DEVELOPMENT_PROJECT_FORM: DevelopmentProjectFormData = {
    organizationName: '',
    organizationId: '',
    contact: '',
    contactId: '',
    contactNumber: '',
    contactEmail: '',
    assignedTo: '',
    expectedCloseDate: '',
    tallyRelease: '',
    tallySerialNo: '',
    projectAmount: '',
    advanceReceived: 'No',
    advanceAmount: '',
    requirements: [{ text: '' }],
    requirementNotes: '',
    sampleDataFiles: [],
    lastRunningTdlFiles: [],
    excelTemplateFiles: [],
};

/** The record id each lookup's name is linked to. */
const LINKED_ID_FIELDS: Readonly<Record<string, 'organizationId' | 'contactId'>> = {
    organizationName: 'organizationId',
    contact: 'contactId',
};

const primaryEmail = (c: Contact) => (c.emailAddress.find((e) => e.isPrimary) ?? c.emailAddress[0])?.email ?? '';

export interface DevelopmentProjectFormProps {
    mode?: 'create' | 'edit' | 'view';
    projectId?: string;
    initialData?: Partial<DevelopmentProjectFormData>;
    /**
     * Create only: fields filled in from the won opportunity the project starts from (CRM-319). They are locked, like a
     * quotation's values taken from its opportunity; a field the opportunity left empty stays editable.
     */
    opportunityFields?: readonly OpportunityFilledField[];
}

/** Values a new project can take from its opportunity (`/development-projects/new?opportunityId=`). */
export type OpportunityFilledField = 'organizationName' | 'contact' | 'contactNumber' | 'contactEmail' | 'tallySerialNo' | 'projectAmount' | 'advanceAmount';

const FROM_OPPORTUNITY_HINT = 'From the opportunity';

export default function DevelopmentProjectForm({ mode = 'create', projectId, initialData, opportunityFields = [] }: DevelopmentProjectFormProps) {
    const router = useRouter();
    const recordReturn = useRecordReturn('development-projects');
    const [projectNumber, setProjectNumber] = useState('');
    const [status, setStatus] = useState('');
    const [audit, setAudit] = useState<RecordAuditStamp>();
    const editable = mode !== 'view';
    const fromOpportunity = (field: OpportunityFilledField) => mode === 'create' && opportunityFields.includes(field);

    // Tally Serial No's checks (Form Builder › Validations, CRM-449): hint, typing limit, numeric keyboard.
    const tallySerialRules = useFieldChecks('development-projects', 'tallySerialNo');
    const { methods, toast, showToast, closeToast, createSubmitHandler, stepwise } = useRhfForm<DevelopmentProjectFormData>({
        schema: developmentProjectFormSchema,
        noPastDates: NO_PAST_DATES.developmentProject,
        module: 'development-projects',
        defaultValues: { ...DEFAULT_DEVELOPMENT_PROJECT_FORM, ...initialData },
        dropdownDefaults: { enabled: mode === 'create', keep: initialData },
        assigneeField: 'assignedTo',
    });

    const { reset, getValues, setValue, watch, control, formState } = methods;
    const { isDirty, isSubmitting } = formState;
    const organizationName = useWatch({ control, name: 'organizationName' });
    const organizationId = useWatch({ control, name: 'organizationId' });
    const contactName = useWatch({ control, name: 'contact' });
    const projectAmount = useWatch({ control, name: 'projectAmount' });
    const advanceReceived = useWatch({ control, name: 'advanceReceived' });
    const advanceAmount = useWatch({ control, name: 'advanceAmount' });

    const { names: organizationNames } = useLookupSuggestions('organization', organizationName ?? '', { similar: true, enabled: editable });
    const { names: contactNames } = useOrgContactSuggestions(contactName, { organizationId, organizationName, enabled: editable });
    const developersQuery = useDevelopers(editable);
    const developers = developersQuery.data?.developers ?? [];
    const assignedTo = useWatch({ control, name: 'assignedTo' });
    // The saved developer keeps their name even when their role no longer sends versions (and in view mode).
    const developerLabels: Record<string, string> = {
        ...(assignedTo ? { [assignedTo]: findCrmUser(assignedTo)?.name || assignedTo } : {}),
        ...Object.fromEntries(developers.map((d) => [d.username, d.fullName])),
    };

    const ended = DEV_PROJECT_ENDED_STATUSES.includes(status);
    const defaultBreadcrumbs: BreadcrumbItem[] = [
        { label: 'Support' },
        { label: 'Development Projects', href: ROUTES.DEVELOPMENT_PROJECTS },
        { label: mode === 'create' ? 'Create Development Project' : `${mode === 'view' ? 'View' : 'Edit'}: ${projectNumber || 'Project'}` },
    ];

    // The saved project, through the query its page and drawer share: from a list, its row draws the form at once and
    // the record refreshes it; a refresh keeps what the user has changed.
    const projectQuery = useDevelopmentProject(projectId, { placeholderFromList: true });
    // The saved project once loaded (not its list row), for the view page's work header, versions and discussion.
    const workProject = mode === 'view' && projectQuery.data && !projectQuery.isPlaceholderData ? projectQuery.data : null;
    const load = useRecordFormSync(projectId, projectQuery, (found, { keepEdits }) => {
        setProjectNumber(found.projectNumber);
        setStatus(found.status);
        setAudit({ createdAt: found.createdAt, createdBy: found.createdBy, updatedAt: found.updatedAt, updatedBy: found.updatedBy, assignedTo: found.assignedTo });
        reset({ ...DEFAULT_DEVELOPMENT_PROJECT_FORM, ...found }, keepEdits ? KEEP_USER_EDITS : undefined);
    });

    // Typing another name into a lookup unlinks its record, so the API resolves the new name instead of keeping the old
    // link. Only the user's edits ('change' events) count: picking a record links it again right after.
    useEffect(() => {
        const { unsubscribe } = watch((_values, { name, type }) => {
            const idField = name ? LINKED_ID_FIELDS[name] : undefined;
            if (type === 'change' && idField && getValues(idField)) setValue(idField, '', { shouldDirty: true });
        });
        return unsubscribe;
    }, [watch, getValues, setValue]);

    // No advance: no Advance Amount (the API clears it too).
    useEffect(() => {
        if (editable && advanceReceived !== 'Yes' && getValues('advanceAmount')) setValue('advanceAmount', '', { shouldDirty: true, shouldValidate: true });
    }, [editable, advanceReceived, getValues, setValue]);

    const touch = { shouldDirty: true, shouldValidate: true } as const;
    const dirty = { shouldDirty: true } as const;

    const handleOrganizationPicked = (org: ExtendedOrganization) => setValue('organizationId', org.id, dirty);

    // Clearing the contact also clears the number and email it filled in (as on the ticket and quotation forms).
    const handleContactCleared = () => {
        setValue('contactId', '', dirty);
        setValue('contactNumber', '', touch);
        setValue('contactEmail', '', touch);
    };

    // Clearing the organization also clears its contact and what that contact filled in (CRM-318).
    const handleOrganizationCleared = () => {
        setValue('organizationId', '', dirty);
        setValue('contact', '', dirty);
        handleContactCleared();
    };

    // Picking a contact fills in their number, email and organization.
    const handleContactPicked = (contact: Contact) => {
        setValue('contactId', contact.id, dirty);
        setValue('contactNumber', contact.mobile || '', touch);
        setValue('contactEmail', primaryEmail(contact), touch);
        if (contact.organizationName) {
            setValue('organizationName', contact.organizationName, touch);
            setValue('organizationId', contact.organizationId ?? '', dirty);
        }
    };

    const submit = createSubmitHandler(async (values) => {
        // Only the record itself is saved over, never values built from its list row.
        if (!load.complete) return;
        try {
            const payload = toDevelopmentProjectPayload(values);
            let savedId = projectId;
            let message = '';
            if (mode === 'create') {
                const created = await developmentProjectService.create(payload);
                savedId = created.id;
                message = `Development project ${created.projectNumber} created successfully!`;
            } else if (projectId) {
                await developmentProjectService.update(projectId, payload);
                message = 'Development project updated successfully!';
            }
            reset(values);
            recordReturn.afterSave({ listPath: ROUTES.DEVELOPMENT_PROJECTS, message, severity: 'success', recordId: savedId });
        } catch (err: unknown) {
            showToast(err instanceof Error ? err.message : 'Failed to save the development project.', 'error');
        }
    });

    const due = balanceDue(projectAmount ?? '', advanceReceived === 'Yes' ? (advanceAmount ?? '') : '');

    return (
        <FormProvider {...methods}>
            <FormConfigProvider module="development-projects">
                <CommonFormLayout
                    loading={load.loading}
                    {...recordSaveGate(mode, load)}
                    isDirty={isDirty}
                    breadcrumbItems={defaultBreadcrumbs}
                    tabs={DEVELOPMENT_PROJECT_FORM_TABS}
                    activeTab="overview"
                    onCancel={() => recordReturn.leave(ROUTES.DEVELOPMENT_PROJECTS, projectId)}
                    onSave={mode === 'view' ? () => router.push(ROUTES.DEVELOPMENT_PROJECT_EDIT(projectId!)) : submit}
                    submitting={isSubmitting}
                    saveLabel={mode === 'view' ? 'Edit Project' : mode === 'edit' ? 'Update Project' : 'Save Project'}
                    stepwise={stepwise}
                    cancelLabel={mode === 'view' ? 'Back' : 'Cancel'}
                    headerExtra={mode === 'view' && projectId ? <PdfActionsButton module="DEVELOPMENT_PROJECT" recordId={projectId} /> : undefined}
                    recordView={{
                        title: organizationName || projectNumber || '',
                        code: projectNumber || undefined,
                        subtitle: status || undefined,
                        avatarIcon: <IntegrationInstructionsOutlinedIcon sx={{ fontSize: 28 }} />,
                        // A closed or cancelled project is read only.
                        editHref: projectId && !ended ? ROUTES.DEVELOPMENT_PROJECT_EDIT(projectId) : undefined,
                        editLabel: 'Edit Project',
                        backHref: ROUTES.DEVELOPMENT_PROJECTS,
                        audit,
                    }}
                    mode={mode}
                    toast={<AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={closeToast} />}
                >
                    {/* The project's work (view mode): status, actions, then its versions, discussion and timeline after the details. */}
                    {workProject && (
                        <Box sx={{ mb: 2 }}>
                            <DevProjectWorkBar project={workProject} onNotify={showToast} />
                        </Box>
                    )}
                    {workProject && showsClosing(workProject) && (
                        <SectionCard icon={<TaskAltOutlinedIcon sx={{ fontSize: 18 }} />} label="Closing">
                            <DevProjectClosingPanel project={workProject} />
                        </SectionCard>
                    )}

                    {/* ── Project Details ── */}
                    <FormSection icon={<IntegrationInstructionsOutlinedIcon sx={{ fontSize: 18 }} />} label="Project Details">
                        <FormGrid columns={3}>
                            <LockedInputs locked={fromOpportunity('organizationName')}>
                                <RhfLookup<DevelopmentProjectFormData, 'organization'>
                                    name="organizationName"
                                    label="Organization Name"
                                    required
                                    options={organizationNames}
                                    lookupType="organization"
                                    onSelectRecord={handleOrganizationPicked}
                                    onClearRecord={handleOrganizationCleared}
                                    hint={fromOpportunity('organizationName') ? FROM_OPPORTUNITY_HINT : undefined}
                                    placeholder="Search or select organization..."
                                />
                            </LockedInputs>
                            <LockedInputs locked={fromOpportunity('contact')}>
                                <RhfLookup<DevelopmentProjectFormData, 'contact'>
                                    name="contact"
                                    label="Contact Person"
                                    required
                                    options={contactNames}
                                    lookupType="contact"
                                    lockedLookupFilters={organizationContactLookupFilters(organizationName)}
                                    onSelectRecord={handleContactPicked}
                                    onClearRecord={handleContactCleared}
                                    hint={fromOpportunity('contact') ? FROM_OPPORTUNITY_HINT : 'Fills the number and email'}
                                    placeholder="Search or select contact..."
                                />
                            </LockedInputs>
                            <LockedInputs locked={fromOpportunity('contactNumber')}>
                                <RhfPhoneField<DevelopmentProjectFormData>
                                    name="contactNumber"
                                    label="Contact Number"
                                    hint={fromOpportunity('contactNumber') ? FROM_OPPORTUNITY_HINT : 'Mobile / direct phone'}
                                    placeholder="e.g. 9800000000"
                                />
                            </LockedInputs>
                            <LockedInputs locked={fromOpportunity('contactEmail')}>
                                <RhfEmailField<DevelopmentProjectFormData>
                                    name="contactEmail"
                                    label="Contact Email"
                                    hint={fromOpportunity('contactEmail') ? FROM_OPPORTUNITY_HINT : undefined}
                                    placeholder="corporate.contact@company.com"
                                />
                            </LockedInputs>
                            <RhfSelect<DevelopmentProjectFormData>
                                name="assignedTo"
                                label="Developer"
                                required
                                keepOptions
                                options={developers.map((d) => d.username)}
                                optionLabels={developerLabels}
                                placeholder={developersQuery.isPending && editable ? 'Loading developers…' : 'Select Developer'}
                                hint={developersQuery.data?.everyone ? 'No role has Send versions yet: everyone is listed' : 'Users whose role can send versions'}
                            />
                            {status && <LockedField name="status" label="Status" value={status} hint="Moves with the project's work" />}
                            <RhfTextField<DevelopmentProjectFormData> name="expectedCloseDate" label="Expected Close Date" type="date" />
                            <RhfSelect<DevelopmentProjectFormData> name="tallyRelease" label="Tally Release" options={TALLY_RELEASES} placeholder="Select Tally Release" />
                            <LockedInputs locked={fromOpportunity('tallySerialNo')}>
                                <RhfTextField<DevelopmentProjectFormData>
                                    name="tallySerialNo"
                                    label="Tally Serial No"
                                    hint={fromOpportunity('tallySerialNo') ? FROM_OPPORTUNITY_HINT : tallySerialRules.hint}
                                    placeholder="e.g. 765432109"
                                    numericOnly={tallySerialRules.digitsOnly}
                                    maxLength={tallySerialRules.maxLength ?? FIELD_MAX_LENGTH.tallySerialNo}
                                    fieldSize="sm"
                                />
                            </LockedInputs>
                        </FormGrid>
                    </FormSection>

                    {/* ── Amount ── */}
                    <FormSection icon={<CurrencyRupeeOutlinedIcon sx={{ fontSize: 18 }} />} label="Amount">
                        <FormGrid columns={3}>
                            <LockedInputs locked={fromOpportunity('projectAmount')}>
                                <RhfAmountField<DevelopmentProjectFormData>
                                    name="projectAmount"
                                    label="Project Amount"
                                    hint={fromOpportunity('projectAmount') ? FROM_OPPORTUNITY_HINT : 'In rupees (₹)'}
                                />
                            </LockedInputs>
                            {/* An advance taken from the opportunity locks Advance Received (Yes) with it (CRM-409). */}
                            <LockedInputs locked={fromOpportunity('advanceAmount')}>
                                <RhfSelect<DevelopmentProjectFormData> name="advanceReceived" label="Advance Received" options={ADVANCE_RECEIVED_OPTIONS} />
                                {advanceReceived === 'Yes' && (
                                    <RhfAmountField<DevelopmentProjectFormData>
                                        name="advanceAmount"
                                        label="Advance Amount"
                                        required
                                        hint={fromOpportunity('advanceAmount') ? FROM_OPPORTUNITY_HINT : 'Not more than the Project Amount'}
                                    />
                                )}
                            </LockedInputs>
                            {due && <LockedField name="balanceDue" label="Balance Due" value={`₹ ${fmtMoney(Number(due))}`} hint="Project Amount less the Advance" />}
                        </FormGrid>
                    </FormSection>

                    {/* ── Requirement & Customization ── */}
                    <FormSection icon={<ChecklistOutlinedIcon sx={{ fontSize: 18 }} />} label="Requirement & Customization">
                        <FormGrid columns={1}>
                            <RequirementChecklistField />
                            <FormGridItem span="full">
                                <RhfTextField<DevelopmentProjectFormData>
                                    name="requirementNotes"
                                    label="Requirement Notes"
                                    multiline
                                    placeholder="Anything else the developer should know..."
                                />
                            </FormGridItem>
                        </FormGrid>
                    </FormSection>

                    {/* ── Attachments ── */}
                    <FormSection icon={<AttachFileOutlinedIcon sx={{ fontSize: 18 }} />} label="Attachments">
                        <FormGrid columns={3}>
                            {PROJECT_FILE_FIELDS.map((field) => (
                                <RhfFileList<DevelopmentProjectFormData> key={field.key} name={field.key} label={field.label} hint={field.hint} module="development-projects" />
                            ))}
                        </FormGrid>
                    </FormSection>
                    <DynamicModuleCustomFields module="development-projects" tabKey="overview" sx={{ px: 0, pb: 0 }} />

                    {workProject && (
                        <>
                            <SectionCard icon={<LayersOutlinedIcon sx={{ fontSize: 18 }} />} label="Versions">
                                <DevProjectVersionsPanel project={workProject} />
                            </SectionCard>
                            <SectionCard icon={<ForumOutlinedIcon sx={{ fontSize: 18 }} />} label="Discussion">
                                <DevProjectDiscussionPanel project={workProject} onNotify={showToast} />
                            </SectionCard>
                            <SectionCard icon={<TimelineOutlinedIcon sx={{ fontSize: 18 }} />} label="Timeline">
                                <DevProjectTimelinePanel project={workProject} />
                            </SectionCard>
                        </>
                    )}
                </CommonFormLayout>
            </FormConfigProvider>
        </FormProvider>
    );
}
