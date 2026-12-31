'use client';

import React, { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Alert, Box, Button, Checkbox, CircularProgress, FormControlLabel, IconButton, TextField, Tooltip, Typography } from '@mui/material';
import ArchiveOutlinedIcon from '@mui/icons-material/ArchiveOutlined';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import FilterAltOutlinedIcon from '@mui/icons-material/FilterAltOutlined';
import KeyOutlinedIcon from '@mui/icons-material/KeyOutlined';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import { SectionCard } from '@/components/forms/SectionCard';
import { errorMessage, inputSx, primaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { formatBytes } from '@/components/settings/system-health/systemHealthUi';
import { fileExportService, generateZipPassword, type FileExportFilter, type FileExportModule } from '@/services/fileExport.service';
import { fmtCount } from '@/utils/formats';

const MODULES: { key: FileExportModule; label: string; hint: string }[] = [
    { key: 'opportunities', label: 'Opportunities', hint: 'Each opportunity’s Upload Doc' },
    { key: 'development-projects', label: 'Development Projects', hint: 'Sample data, TDL, templates, version files' },
];

const hintSx = { fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.55 } as const;
const iconButtonSx = {
    width: 36,
    height: 36,
    border: '1px solid var(--mui-palette-border-main)',
    borderRadius: '8px',
    color: 'var(--mui-palette-text-secondary)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
} as const;

/** Hands the ZIP to the browser, which streams it to disk (the session cookie authenticates it). */
function startDownload(url: string) {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
}

/**
 * Admin › Data › File Export (CRM-345): every file uploaded to opportunities and development projects as one
 * password-protected ZIP (AES-256). The browser makes the password and shows it here; the CRM uses it for this ZIP
 * only, never stores it, decrypts the files on the fly and streams them straight into the download. Every export is
 * audited and listed in Export History.
 */
export function FileExportView() {
    const [modules, setModules] = useState<FileExportModule[]>(['opportunities', 'development-projects']);
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');
    // Rendered in the browser only (AdminPageShell waits for the sign-in), so the password is made there.
    const [password, setPassword] = useState(() => generateZipPassword());
    const [saved, setSaved] = useState(false);
    const [copied, setCopied] = useState(false);
    const [started, setStarted] = useState<number | null>(null);

    const badRange = Boolean(from && to && from > to);
    const filter = useMemo<FileExportFilter>(() => ({ modules, ...(from ? { from } : {}), ...(to && !badRange ? { to } : {}) }), [modules, from, to, badRange]);
    const preview = useQuery({
        queryKey: ['admin', 'file-export', 'preview', filter],
        queryFn: () => fileExportService.preview(filter),
        enabled: modules.length > 0 && !badRange,
    });
    const download = useMutation({
        mutationFn: () => fileExportService.createTicket(filter, password),
        onSuccess: (res) => {
            startDownload(fileExportService.downloadUrl(res.ticket));
            setStarted(res.files);
        },
    });

    const toggle = (key: FileExportModule) => {
        setStarted(null);
        setModules((current) => (current.includes(key) ? current.filter((m) => m !== key) : [...current, key]));
    };
    const newPassword = () => {
        setPassword(generateZipPassword());
        setSaved(false);
        setCopied(false);
        setStarted(null);
    };
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(password);
            setCopied(true);
        } catch {
            setCopied(false);
        }
    };

    const p = preview.data;
    const canDownload = modules.length > 0 && !badRange && saved && Boolean(password) && (p?.files ?? 0) > 0 && !download.isPending;

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, pb: 2 }}>
            <Box sx={{ ...surfaceSx, p: { xs: 2, md: 2.5 }, display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
                <Box
                    sx={{
                        width: 40,
                        height: 40,
                        borderRadius: '10px',
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: 'var(--mui-palette-primary-soft)',
                        border: '1px solid var(--mui-palette-primary-softBorder)',
                        color: 'var(--crm-text-blue-600)',
                    }}
                >
                    <ArchiveOutlinedIcon />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                    <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)' }}>
                        File Export
                    </Typography>
                    <Typography sx={{ ...hintSx, fontSize: '0.8rem', mt: 0.25 }}>
                        Download the files uploaded to records as one password-protected ZIP. The CRM unlocks each file on the fly and streams it straight
                        into your download: no unprotected copy is left on the server. Every export is recorded in Export History.
                    </Typography>
                </Box>
            </Box>

            <SectionCard label="What to export" icon={<FilterAltOutlinedIcon fontSize="small" />}>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: { xs: 0.5, sm: 3 } }}>
                    {MODULES.map((m) => (
                        <FormControlLabel
                            key={m.key}
                            control={<Checkbox checked={modules.includes(m.key)} onChange={() => toggle(m.key)} />}
                            label={
                                <Box>
                                    <Typography sx={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>{m.label}</Typography>
                                    <Typography sx={{ ...hintSx, fontSize: '0.74rem' }}>{m.hint}</Typography>
                                </Box>
                            }
                            sx={{ m: 0, alignItems: 'flex-start', '& .MuiCheckbox-root': { pt: 0.25 } }}
                        />
                    ))}
                </Box>
                <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap', mt: 2 }}>
                    <TextField
                        type="date"
                        size="small"
                        label="Uploaded from"
                        value={from}
                        onChange={(e) => {
                            setFrom(e.target.value);
                            setStarted(null);
                        }}
                        slotProps={{ inputLabel: { shrink: true } }}
                        sx={{ ...inputSx, width: { xs: 'calc(50% - 5px)', sm: 180 } }}
                    />
                    <TextField
                        type="date"
                        size="small"
                        label="Uploaded to"
                        value={to}
                        onChange={(e) => {
                            setTo(e.target.value);
                            setStarted(null);
                        }}
                        error={badRange}
                        helperText={badRange ? 'Must be on or after the start date' : undefined}
                        slotProps={{ inputLabel: { shrink: true } }}
                        sx={{ ...inputSx, width: { xs: 'calc(50% - 5px)', sm: 180 } }}
                    />
                </Box>
                <Typography sx={{ ...hintSx, mt: 1 }}>Leave the dates empty to export every file. Files of deleted records are not included.</Typography>

                <Box sx={{ mt: 2, p: 1.5, borderRadius: '10px', backgroundColor: 'var(--mui-palette-background-subtle)', border: '1px solid var(--mui-palette-border-main)' }}>
                    {modules.length === 0 ? (
                        <Typography sx={hintSx}>Pick at least one module.</Typography>
                    ) : preview.isLoading ? (
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <CircularProgress size={16} />
                            <Typography sx={hintSx}>Counting the files…</Typography>
                        </Box>
                    ) : preview.isError ? (
                        <Typography sx={{ ...hintSx, color: 'var(--mui-palette-error-main)' }}>{errorMessage(preview.error)}</Typography>
                    ) : p ? (
                        <>
                            <Typography sx={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                                {fmtCount(p.files)} {p.files === 1 ? 'file' : 'files'} · {formatBytes(p.totalBytes)}
                            </Typography>
                            <Typography sx={hintSx}>{p.byModule.map((m) => `${m.label}: ${fmtCount(m.files)}`).join(' · ')}</Typography>
                            {p.infected > 0 && (
                                <Typography sx={{ ...hintSx, color: 'var(--mui-palette-warning-main)', mt: 0.5 }}>
                                    {fmtCount(p.infected)} {p.infected === 1 ? 'file was' : 'files were'} found to contain a virus and will be left out (listed in
                                    _index.csv).
                                </Typography>
                            )}
                        </>
                    ) : null}
                </Box>
            </SectionCard>

            <SectionCard label="ZIP password" icon={<KeyOutlinedIcon fontSize="small" />}>
                <Typography sx={hintSx}>
                    The ZIP is locked with this password (AES-256). It is made in your browser and shown only here: the CRM does not keep it, so nobody can
                    get it back later. Save it in your password manager before you download.
                </Typography>
                <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', mt: 1.5, flexWrap: 'wrap' }}>
                    <TextField
                        size="small"
                        value={password}
                        slotProps={{ htmlInput: { readOnly: true, 'aria-label': 'ZIP password', spellCheck: false } }}
                        sx={{
                            ...inputSx,
                            flex: '1 1 260px',
                            minWidth: 0,
                            '& input': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', letterSpacing: '0.04em' },
                        }}
                    />
                    <Tooltip title={copied ? 'Copied' : 'Copy password'}>
                        <IconButton onClick={copy} sx={iconButtonSx} aria-label="Copy password">
                            <ContentCopyRoundedIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                    <Tooltip title="Make a new password">
                        <IconButton onClick={newPassword} sx={iconButtonSx} aria-label="Make a new password">
                            <RefreshRoundedIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                </Box>
                <FormControlLabel
                    control={<Checkbox checked={saved} onChange={(e) => setSaved(e.target.checked)} />}
                    label="I have saved this password somewhere safe"
                    sx={{ mt: 1, ml: 0, '& .MuiFormControlLabel-label': { fontSize: '0.84rem', color: 'var(--crm-slate-700)' } }}
                />
                <Typography sx={{ ...hintSx, mt: 0.5 }}>
                    Open the ZIP with 7-Zip or WinRAR (Windows), Archive Utility or Keka (Mac), or 7z (Linux). Windows’ built-in “Extract all” can’t
                    open password-protected ZIPs of this kind.
                </Typography>
            </SectionCard>

            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                {download.isError && <Alert severity="error">{errorMessage(download.error)}</Alert>}
                {started !== null && !download.isError && (
                    <Alert severity="success">
                        Your download of {fmtCount(started)} {started === 1 ? 'file' : 'files'} has started. Large exports take a while: keep this tab open until
                        the browser says it has finished.
                    </Alert>
                )}
                <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <Button
                        variant="contained"
                        startIcon={download.isPending ? <CircularProgress size={16} sx={{ color: 'inherit' }} /> : <FileDownloadOutlinedIcon />}
                        disabled={!canDownload}
                        onClick={() => download.mutate()}
                        sx={{ ...primaryButtonSx, color: '#ffffff', minHeight: 40, width: { xs: '100%', sm: 'auto' } }}
                    >
                        Download ZIP
                    </Button>
                </Box>
            </Box>
        </Box>
    );
}
