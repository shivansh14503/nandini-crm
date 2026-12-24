'use client';

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FormProvider, useForm, useWatch } from 'react-hook-form';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';

import { ExistingRecordMatches, FIELD_MAX_LENGTH, RhfFileUpload, RhfLookup, RhfTextField, useDuplicateConfirm, usePickerAutofill } from '@/components/forms';
import { DuplicateNoticesProvider } from '@/components/forms/DuplicateNotices';
import { serverFieldErrorType } from '@/components/forms/FieldNotice';
import { dialogHintSx, dialogPaperSx, dialogTitleSx, outlinedButtonSx } from '@/components/development-projects/devProjectUi';
import { primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { FormConfigProvider } from '@/context/FormConfigContext';
import { queryKeys } from '@/hooks/queries/queryKeys';
import { useFormConfigs } from '@/hooks/queries/useFormConfigs';
import { ApiClientError } from '@/services/apiClient';
import { documentService } from '@/services/document.service';
import type { Document } from '@/types/document.types';
import type { DuplicateMatch } from '@/types/duplicates.types';
import type { Opportunity } from '@/types/opportunity.types';
import type { RecordFile } from '@/types/recordFile.types';
import { validateConfiguredFields } from '@/utils/formConfig';
import { DOCUMENT_LABELS as L, documentTitle } from './documentDisplay';

interface DocumentFormValues {
    /** The opportunity picked, by its label, and its id (new documents only). */
    opportunity: string;
    opportunityId: string;
    /** Read by the opportunity form's Field Rules: a document exists only while Add Document is Yes. */
    addDocument: 'Yes';
    salesStage: string;
    documentNo: string;
    documentDate: string;
    documentFile: RecordFile | null;
}

const FIELDS: readonly (keyof DocumentFormValues)[] = ['documentNo', 'documentDate', 'documentFile'];
const LINKED_ID_FIELDS = { opportunity: 'opportunityId' } as const;

/** The document an opportunity already has, as the duplicate notes list it. */
const toMatch = (d: Document): DuplicateMatch => ({
    ref: `document:${d.id}`,
    ruleId: 'documents.opportunity',
    ruleLabel: 'One document per opportunity',
    action: 'block',
    acknowledged: false,
    field: 'opportunityId',
    fieldLabel: L.opportunity,
    method: 'exact',
    value: d.opportunityCode,
    module: 'documents',
    matchedField: 'opportunityId',
    matchKind: 'exact',
    visible: true,
    id: d.id,
    name: documentTitle(d),
    organizationName: d.organizationName,
});

export interface DocumentFormDialogProps {
    /** The document to change; null adds one. */
    document: Document | null;
    onClose: () => void;
    onSaved: (saved: Document, message: string) => void;
}

/**
 * New / Edit document (CRM-693): the opportunity form's Documentation fields (Document No, Document Date, Upload Doc) with
 * their Form Builder labels, required marks and Field Rules, and for a new one the opportunity it belongs to. An
 * opportunity has one document: picking one that already has it shows that document with a View link.
 */
export function DocumentFormDialog({ document, onClose, onSaved }: DocumentFormDialogProps) {
    const isNew = !document;
    const configs = useFormConfigs();
    const methods = useForm<DocumentFormValues>({
        defaultValues: {
            opportunity: document?.opportunity ?? '',
            opportunityId: document?.opportunityId ?? '',
            addDocument: 'Yes',
            salesStage: document?.salesStage ?? '',
            documentNo: document?.documentNo ?? '',
            documentDate: document?.documentDate ?? '',
            documentFile: document?.documentFile ?? null,
        },
    });
    const { control, handleSubmit, setError, formState } = methods;
    const [failure, setFailure] = useState('');
    const { dialog: duplicateDialog, saveWithDuplicateConfirm } = useDuplicateConfirm();
    const autofill = usePickerAutofill<DocumentFormValues>(methods, { linkedIds: LINKED_ID_FIELDS });

    // Live check: the document the picked opportunity already has (the save checks again).
    const opportunityId = useWatch({ control, name: 'opportunityId' });
    const existingQuery = useQuery({
        queryKey: [...queryKeys.documents.lists(), 'of-opportunity', opportunityId],
        queryFn: () => documentService.list({ opportunityId, page: 1, limit: 1 }),
        enabled: isNew && Boolean(opportunityId),
    });
    const existing = isNew && opportunityId ? existingQuery.data?.data[0] : undefined;
    const notices = useMemo(
        () => (existing ? { opportunity: <ExistingRecordMatches matches={[toMatch(existing)]} title="This opportunity already has a document" /> } : {}),
        [existing],
    );

    const submit = handleSubmit(async (values) => {
        setFailure('');
        if (isNew && !values.opportunityId) return setError('opportunity', { type: 'required', message: values.opportunity.trim() ? `Pick the ${L.opportunity} from the list.` : `${L.opportunity} is required.` });
        if (existing) return;
        const issues = validateConfiguredFields(configs, 'opportunities', values).filter((issue) => (FIELDS as readonly string[]).includes(issue.path));
        if (issues.length) return issues.forEach((issue) => setError(issue.path as keyof DocumentFormValues, { type: 'config', message: issue.message }));

        const input = { documentNo: values.documentNo.trim(), documentDate: values.documentDate, documentFile: values.documentFile };
        try {
            const saved = document
                ? await documentService.update(document.id, input)
                : await saveWithDuplicateConfirm(() => documentService.create({ ...input, opportunityId: values.opportunityId }));
            if (saved) onSaved(saved, document ? 'Document updated successfully.' : `Document added to ${saved.opportunityCode}.`);
        } catch (err) {
            let marked = false;
            for (const issue of err instanceof ApiClientError ? (err.details?.errors ?? []) : []) {
                const name = issue.path?.[0] === 'opportunityId' ? 'opportunity' : (issue.path?.[0] as keyof DocumentFormValues);
                if (name !== 'opportunity' && !FIELDS.includes(name)) continue;
                setError(name, { type: serverFieldErrorType(err), message: issue.message });
                marked = true;
            }
            if (!marked) setFailure(err instanceof Error && err.message ? err.message : 'The document could not be saved.');
        }
    });

    const busy = formState.isSubmitting;
    return (
        <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm" slotProps={{ paper: { sx: dialogPaperSx } }}>
            <DialogTitle sx={dialogTitleSx}>{isNew ? 'New Document' : 'Edit Document'}</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
                <Typography sx={dialogHintSx}>
                    {isNew
                        ? "It is kept in the opportunity's Documentation section. Each opportunity has one document."
                        : `Document of ${[document.opportunityCode, document.opportunity].filter(Boolean).join(' · ')}.`}
                </Typography>
                <FormProvider {...methods}>
                    <DuplicateNoticesProvider notices={notices}>
                        {/* The opportunity form's labels, required marks and Field Rules. */}
                        <FormConfigProvider module="opportunities">
                            {isNew && (
                                <RhfLookup<DocumentFormValues, 'opportunity'>
                                    name="opportunity"
                                    label={L.opportunity}
                                    required
                                    lookupType="opportunity"
                                    onSelectRecord={(opportunity: Opportunity) => autofill.pick('opportunity', { opportunityId: opportunity.id, salesStage: opportunity.salesStage })}
                                    placeholder="Search or select opportunity..."
                                />
                            )}
                            {/* A plain grid: the form's FormGrid would also show the section's custom fields, which belong to the opportunity. */}
                            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2 }}>
                                <RhfTextField<DocumentFormValues> name="documentNo" label={L.documentNo} hint="PO / document reference" placeholder="e.g. PO-2026-0188" maxLength={FIELD_MAX_LENGTH.shortCode} />
                                <RhfTextField<DocumentFormValues> name="documentDate" label={L.documentDate} hint="Date on the document" type="date" allowPastDates />
                            </Box>
                            <RhfFileUpload<DocumentFormValues> name="documentFile" label={L.documentFile} module="opportunities" hint="PDF, image, Word or Excel" />
                        </FormConfigProvider>
                    </DuplicateNoticesProvider>
                </FormProvider>
                {failure && (
                    <Alert severity="error" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                        {failure}
                    </Alert>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button onClick={onClose} disabled={busy} sx={outlinedButtonSx}>
                    Cancel
                </Button>
                <Button onClick={() => void submit()} disabled={busy || Boolean(existing)} variant="contained" sx={primaryButtonSx}>
                    {busy ? 'Saving...' : isNew ? 'Save document' : 'Save changes'}
                </Button>
            </DialogActions>
            {duplicateDialog}
        </Dialog>
    );
}
