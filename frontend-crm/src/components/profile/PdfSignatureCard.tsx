'use client';

import React, { useRef } from 'react';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import HistoryEduOutlinedIcon from '@mui/icons-material/HistoryEduOutlined';
import UploadOutlinedIcon from '@mui/icons-material/UploadOutlined';
import DeleteOutlinedIcon from '@mui/icons-material/DeleteOutlined';
import { ENV } from '@/config/env';
import { errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useRemoveSignature, useUploadSignature } from '@/hooks/queries/useProfile';
import type { ProfileDto } from '@/types/profile.types';
import type { Notify } from './ProfileView';
import { cardButtonLayoutSx, ProfileCard } from './profileUi';

/**
 * My Profile › Profile › Signature for PDFs (CRM-428): the image a quotation's PDF signs with when the template's
 * Signature block prints the sales person's signature. Saved as soon as it is picked.
 */
export function PdfSignatureCard({ profile, notify, readOnly }: { profile: ProfileDto; notify: Notify; readOnly?: boolean }) {
    const fileRef = useRef<HTMLInputElement | null>(null);
    const upload = useUploadSignature();
    const remove = useRemoveSignature();
    const busy = upload.isPending || remove.isPending;

    const onFile = async (file: File | undefined) => {
        if (!file) return;
        try {
            await upload.mutateAsync(file);
            notify('Signature saved.');
        } catch (err) {
            notify(errorMessage(err, 'Could not save your signature.'), 'error');
        }
    };
    const onRemove = async () => {
        try {
            await remove.mutateAsync();
            notify('Signature removed.');
        } catch (err) {
            notify(errorMessage(err, 'Could not remove your signature.'), 'error');
        }
    };

    return (
        <ProfileCard
            id="pdf-signature"
            icon={<HistoryEduOutlinedIcon fontSize="small" />}
            title="Signature for PDFs"
            description="Printed on the quotations you are the sales person of, where their PDF template signs with the sales person's signature. A PNG with a transparent background looks best."
        >
            <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 2, alignItems: { xs: 'stretch', sm: 'center' } }}>
                <Box
                    // `light`: a signature is drawn for white paper, so the preview stays light in dark mode too.
                    className="light"
                    sx={{
                        width: { xs: '100%', sm: 240 },
                        height: 96,
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderRadius: '8px',
                        border: '1px dashed var(--mui-palette-border-strong)',
                        backgroundColor: 'var(--mui-palette-background-paper)',
                        p: 1,
                    }}
                >
                    {profile.signatureUrl ? (
                        <Box component="img" src={`${ENV.API_URL}${profile.signatureUrl}`} alt="Your signature" sx={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                    ) : (
                        <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>No signature yet</Typography>
                    )}
                </Box>
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                    <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => void onFile(e.target.files?.[0]).finally(() => (e.target.value = ''))} />
                    <Button
                        variant="outlined"
                        startIcon={upload.isPending ? <CircularProgress size={14} /> : <UploadOutlinedIcon />}
                        onClick={() => fileRef.current?.click()}
                        disabled={busy || readOnly}
                        sx={{ ...secondaryButtonSx, ...cardButtonLayoutSx }}
                    >
                        {profile.signatureUrl ? 'Replace' : 'Upload'}
                    </Button>
                    {profile.signatureUrl && (
                        <Button
                            variant="outlined"
                            startIcon={remove.isPending ? <CircularProgress size={14} /> : <DeleteOutlinedIcon />}
                            onClick={() => void onRemove()}
                            disabled={busy || readOnly}
                            sx={{
                                ...secondaryButtonSx,
                                ...cardButtonLayoutSx,
                                '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
                            }}
                        >
                            Remove
                        </Button>
                    )}
                </Box>
            </Box>
        </ProfileCard>
    );
}
