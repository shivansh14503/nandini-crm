'use client';

import { useState } from 'react';
import { Alert, Box, Skeleton } from '@mui/material';
import DrawOutlinedIcon from '@mui/icons-material/DrawOutlined';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { useMyPreferences, useUpdatePreferences } from '@/hooks/queries/useProfile';
import type { Notify } from './ProfileView';
import { CardSaveFooter, ProfileCard } from './profileUi';

/**
 * My Profile › Profile › Email signature (COM-01): plain text added under the emails the user sends from a record.
 * It may use merge fields such as {{sender.phone}}. No character limit. Explicit save.
 */
export function EmailSignatureCard({ notify }: { notify: Notify }) {
    const preferences = useMyPreferences();
    const update = useUpdatePreferences();
    const [draft, setDraft] = useState<string | undefined>(undefined);
    const saved = preferences.data?.emailSignature ?? '';
    const value = draft ?? saved;
    const dirty = value.trim() !== saved.trim();
    const saving = update.isPending;

    const onSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!dirty) return;
        try {
            await update.mutateAsync({ emailSignature: value.trim() || null });
            setDraft(undefined);
            notify('Email signature saved.');
        } catch (err) {
            notify(errorMessage(err, 'Could not save your email signature.'), 'error');
        }
    };

    return (
        <ProfileCard
            id="email-signature"
            icon={<DrawOutlinedIcon fontSize="small" />}
            title="Email signature"
            description="Added at the end of the emails you send from a lead, opportunity, quotation, contact or ticket."
        >
            {preferences.isPending ? (
                <Skeleton variant="rounded" height={96} />
            ) : preferences.isError ? (
                <Alert severity="error">{errorMessage(preferences.error, 'Could not load your signature.')}</Alert>
            ) : (
                <Box component="form" noValidate onSubmit={onSubmit}>
                    <LongTextInput
                        label="Email signature"
                        name="emailSignature"
                        value={value}
                        onChange={setDraft}
                        disabled={saving}
                        placeholder={'Regards,\n{{sender.fullName}}\n{{sender.jobTitle}}, {{company.name}}\n{{sender.phone}}'}
                        helperText="Plain text. Fields in {{ }} such as {{sender.phone}} fill themselves in when you send."
                    />
                    <CardSaveFooter dirty={dirty} saving={saving} onCancel={() => setDraft(undefined)} />
                </Box>
            )}
        </ProfileCard>
    );
}
