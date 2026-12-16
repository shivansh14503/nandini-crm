'use client';

import React, { useRef, useState } from 'react';
import { Alert, Box, Button, MenuItem, Skeleton, TextField, Typography } from '@mui/material';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import FileUploadOutlinedIcon from '@mui/icons-material/FileUploadOutlined';
import { errorMessage, inputSx, panelHeaderSx, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { companyLogoSrc, useCompanySettings, useSaveCompanyLogo, useSaveCompanySettings } from '@/hooks/queries/useCompanySettings';
import { MONTH_NAMES } from '@/types/companySettings.types';
import { fmtInstant } from '@/utils/formats';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const LOGO_MAX_BYTES = 1024 * 1024;
const buttonSx = { minHeight: 40 } as const;
const labelSx = { display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--crm-slate-700)', mb: 0.5 } as const;
const hintSx = { fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', mt: 0.5 } as const;

type Notify = (message: string, severity?: 'success' | 'error') => void;

/**
 * Company Profile (ORG-01): the company logo (app header, sign-in page, PDFs without a logo of their own, emails), the
 * month the financial year starts (Document Series numbering, reports) and the business time zone (a server setting).
 */
export function CompanyProfilePanel({ notify }: { notify: Notify }) {
    const query = useCompanySettings();
    const saveSettings = useSaveCompanySettings();
    const saveLogo = useSaveCompanyLogo();
    const fileInput = useRef<HTMLInputElement>(null);
    // The admin's pick before Save; null = the saved month.
    const [draftMonth, setDraftMonth] = useState<number | null>(null);
    const saved = query.data?.fyStartMonth ?? null;
    const fyStartMonth = draftMonth ?? saved;

    const onPickLogo = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        if (!LOGO_TYPES.includes(file.type)) return notify('Pick a PNG, JPEG or WebP image.', 'error');
        if (file.size > LOGO_MAX_BYTES) return notify('The logo cannot be larger than 1 MB.', 'error');
        try {
            await saveLogo.mutateAsync(file);
            notify('Company logo saved.');
        } catch (err) {
            notify(errorMessage(err, 'Could not save the logo.'), 'error');
        }
    };

    const onRemoveLogo = async () => {
        try {
            await saveLogo.mutateAsync(null);
            notify('Company logo removed. The built-in logo is shown again.');
        } catch (err) {
            notify(errorMessage(err, 'Could not remove the logo.'), 'error');
        }
    };

    const onSaveFy = async () => {
        if (fyStartMonth === null) return;
        try {
            await saveSettings.mutateAsync({ fyStartMonth });
            setDraftMonth(null);
            notify(`The financial year now starts in ${MONTH_NAMES[fyStartMonth - 1]}.`);
        } catch (err) {
            notify(errorMessage(err, 'Could not save the financial year.'), 'error');
        }
    };

    return (
        <Box component="section" aria-labelledby="company-profile-title" sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
            <Box sx={panelHeaderSx}>
                <Typography id="company-profile-title" component="h2" sx={{ ...sectionTitleCaseSx, fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>
                    Company Profile
                </Typography>
                <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                    The logo, financial year and time zone the whole CRM uses.
                </Typography>
            </Box>
            <Box sx={{ p: { xs: 1.5, md: 2 } }}>
                {query.isPending ? (
                    <Skeleton variant="rounded" height={120} sx={{ borderRadius: '10px' }} />
                ) : query.isError || !query.data ? (
                    <Alert
                        severity="error"
                        sx={{ borderRadius: '10px', alignItems: 'center' }}
                        action={
                            <Button size="small" variant="outlined" sx={{ ...secondaryButtonSx, ...buttonSx }} onClick={() => void query.refetch()} disabled={query.isFetching}>
                                Try again
                            </Button>
                        }
                    >
                        {errorMessage(query.error, 'Could not load the company profile.')}
                    </Alert>
                ) : (
                    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 3fr) minmax(0, 2fr)' }, gap: { xs: 2.5, md: 3 } }}>
                        {/* Logo */}
                        <Box sx={{ minWidth: 0 }}>
                            <Typography sx={labelSx}>Company logo</Typography>
                            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2 }}>
                                <Box
                                    sx={{
                                        width: 160,
                                        maxWidth: '100%',
                                        height: 88,
                                        borderRadius: '10px',
                                        border: '1px dashed var(--mui-palette-border-strong)',
                                        backgroundColor: 'var(--mui-palette-background-subtle)',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        p: 1.5,
                                        flexShrink: 0,
                                    }}
                                >
                                    <Box
                                        component="img"
                                        src={companyLogoSrc(query.data.logo?.url)}
                                        alt={query.data.logo ? 'Company logo' : 'Built-in logo'}
                                        sx={{ display: 'block', maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                                    />
                                </Box>
                                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0, flex: '1 1 200px' }}>
                                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                                        {query.data.logo ? query.data.logo.fileName : 'Built-in logo (none uploaded)'}
                                    </Typography>
                                    {query.data.logo && (
                                        <Typography sx={{ ...hintSx, mt: 0 }}>Uploaded {fmtInstant(query.data.logo.updatedAt)}</Typography>
                                    )}
                                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                                        <Button
                                            variant="outlined"
                                            sx={{ ...secondaryButtonSx, ...buttonSx }}
                                            startIcon={<FileUploadOutlinedIcon />}
                                            disabled={saveLogo.isPending}
                                            onClick={() => fileInput.current?.click()}
                                        >
                                            {query.data.logo ? 'Replace' : 'Upload logo'}
                                        </Button>
                                        {query.data.logo && (
                                            <Button
                                                variant="outlined"
                                                sx={{
                                                    ...secondaryButtonSx,
                                                    ...buttonSx,
                                                    '&:hover': {
                                                        color: 'var(--mui-palette-error-main)',
                                                        backgroundColor: 'var(--mui-palette-error-soft)',
                                                        borderColor: 'var(--mui-palette-error-softBorder)',
                                                    },
                                                }}
                                                startIcon={<DeleteOutlineRoundedIcon />}
                                                disabled={saveLogo.isPending}
                                                onClick={() => void onRemoveLogo()}
                                            >
                                                Remove
                                            </Button>
                                        )}
                                    </Box>
                                    <input ref={fileInput} type="file" accept={LOGO_TYPES.join(',')} hidden onChange={(e) => void onPickLogo(e)} />
                                </Box>
                            </Box>
                            <Typography sx={hintSx}>
                                PNG, JPEG or WebP, at most 1 MB. Shown in the app header, on the sign-in page, in emails and on PDFs whose template has no logo of
                                its own.
                            </Typography>
                        </Box>

                        {/* Financial year and time zone */}
                        <Box sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                            <Box>
                                <Typography component="label" htmlFor="company-fy-start" sx={labelSx}>
                                    Financial year starts in
                                </Typography>
                                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                                    <TextField
                                        id="company-fy-start"
                                        select
                                        size="small"
                                        value={fyStartMonth ?? ''}
                                        onChange={(e) => setDraftMonth(Number(e.target.value))}
                                        sx={{ ...inputSx, flex: '1 1 160px', minWidth: 0 }}
                                    >
                                        {MONTH_NAMES.map((name, i) => (
                                            <MenuItem key={name} value={i + 1} sx={{ fontSize: '0.85rem' }}>
                                                {name}
                                            </MenuItem>
                                        ))}
                                    </TextField>
                                    <Button
                                        variant="contained"
                                        sx={{ ...primaryButtonSx, ...buttonSx }}
                                        disabled={fyStartMonth === null || fyStartMonth === saved || saveSettings.isPending}
                                        onClick={() => void onSaveFy()}
                                    >
                                        Save
                                    </Button>
                                </Box>
                                <Typography sx={hintSx}>Document Series numbers restart on the 1st of this month. Numbers already issued never change.</Typography>
                            </Box>
                            <Box>
                                <Typography sx={labelSx}>Business time zone</Typography>
                                <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{query.data.timeZone}</Typography>
                                <Typography sx={hintSx}>Business hours, reminders and scheduled jobs run in this time zone. It is a server setting.</Typography>
                            </Box>
                        </Box>
                    </Box>
                )}
            </Box>
        </Box>
    );
}
