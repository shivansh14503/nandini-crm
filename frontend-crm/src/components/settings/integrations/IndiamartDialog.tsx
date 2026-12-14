'use client';

import React, { useMemo, useState } from 'react';
import {
    Alert,
    Autocomplete,
    Box,
    Button,
    Checkbox,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    IconButton,
    InputAdornment,
    MenuItem,
    TextField,
    Tooltip,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import TuneRoundedIcon from '@mui/icons-material/TuneRounded';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import { personName } from '@/components/common/AssignmentExplanation';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { deleteIconButtonSx } from '@/components/settings/duplicate-rules/duplicateRulesUi';
import { ConfirmDeleteDialog, PillTabs, errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useDropdownOptions } from '@/hooks/queries/useFormConfigs';
import { useIndiamartMutations } from '@/hooks/queries/useIntegrationsAdmin';
import { getCrmUsers } from '@/services/masterData.store';
import { sortByUserTier, userOptionRow, userTierGroup, withUserRoleTag } from '@/components/common/UserRoleTag';
import { PRODUCT_CATEGORIES } from '@/types/lead.types';
import {
    INDIAMART_QUERY_TYPES,
    INDIAMART_QUERY_TYPE_LABELS,
    PRODUCT_MAP_MAX,
    PULL_MINUTES_MAX,
    PULL_MINUTES_MIN,
    defaultIndiamartSettings,
    type Connector,
    type IndiamartKeyTest,
    type IndiamartSettings,
} from '@/types/integration.types';
import { fmtInstant } from '@/utils/formats';
import { IndiamartRunLog } from './IndiamartRunLog';

const smallText = { fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' } as const;
const sectionTitle = { fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)' } as const;
const boxSx = { p: 1.5, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)' } as const;
const KEY_MIN = 20;
const PULL_CHOICES = [5, 10, 15, 20, 30, 45, 60].filter((m) => m >= PULL_MINUTES_MIN && m <= PULL_MINUTES_MAX);

export type IndiamartTab = 'setup' | 'log';

function KeySection({ connector, onSaved }: { connector: Connector; onSaved: (message: string) => void }) {
    const setup = connector.indiamart;
    const { save, removeKey, test } = useIndiamartMutations();
    const [apiKey, setApiKey] = useState('');
    const [show, setShow] = useState(false);
    const [result, setResult] = useState<IndiamartKeyTest | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [confirmRemove, setConfirmRemove] = useState(false);
    const typed = apiKey.trim();
    const tooShort = typed.length > 0 && typed.length < KEY_MIN;
    const busy = save.isPending || removeKey.isPending || test.isPending;
    const hint = setup?.savedKey;

    const runTest = (key?: string) => {
        setError(null);
        setResult(null);
        test.mutate(key, { onSuccess: setResult, onError: (err) => setError(errorMessage(err, 'Could not test the key.')) });
    };
    const saveKey = () => {
        setError(null);
        save.mutate(
            { apiKey: typed },
            {
                onSuccess: () => {
                    setApiKey('');
                    setResult(null);
                    onSaved(hint ? 'Key replaced.' : 'Key saved. IndiaMART is on: the first pull runs within a minute.');
                },
                onError: (err) => setError(errorMessage(err, 'Could not save the key.')),
            },
        );
    };
    const remove = () => {
        setConfirmRemove(false);
        removeKey.mutate(undefined, { onSuccess: () => onSaved('Key removed. IndiaMART is off.'), onError: (err) => setError(errorMessage(err, 'Could not remove the key.')) });
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            <Typography sx={sectionTitle}>Pull API key</Typography>
            <Typography sx={smallText}>
                In IndiaMART Lead Manager, open Import/Export Leads › Pull API and generate the key. A key unused for 7 days expires; the pulls keep it in use.
            </Typography>
            <Box sx={boxSx}>
                <Typography sx={smallText}>
                    {hint
                        ? `Saved${hint.last4 ? `, ending in ${hint.last4}` : ''}. Added by ${personName(hint.updatedBy)} on ${fmtInstant(hint.updatedAt)}.`
                        : 'No key saved yet.'}
                    {setup?.unreadable ? ' It can’t be opened (the encryption key changed): save it again.' : ''}
                </Typography>
                {hint && (
                    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 1 }}>
                        <Button size="small" variant="outlined" sx={{ ...secondaryButtonSx, minHeight: 36 }} disabled={busy} onClick={() => runTest()}>
                            {test.isPending && !typed ? 'Testing…' : 'Test the saved key'}
                        </Button>
                        <Button
                            size="small"
                            onClick={() => setConfirmRemove(true)}
                            disabled={busy}
                            sx={{ minHeight: 36, textTransform: 'none', fontWeight: 600, color: 'var(--mui-palette-error-main)', '&:hover': { backgroundColor: 'var(--mui-palette-error-soft)' } }}
                        >
                            Remove key
                        </Button>
                    </Box>
                )}
            </Box>
            {setup && !setup.encryptionReady ? (
                <Alert severity="warning" sx={{ overflowWrap: 'anywhere' }}>
                    The server has no encryption key (INTEGRATIONS_ENCRYPTION_KEY), so a key can&apos;t be saved here yet. The Calendar &amp; email tab shows how to set it.
                </Alert>
            ) : (
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                    <TextField
                        label={hint ? 'New key' : 'Key'}
                        value={apiKey}
                        onChange={(e) => {
                            setApiKey(e.target.value);
                            setResult(null);
                        }}
                        type={show ? 'text' : 'password'}
                        autoComplete="off"
                        size="small"
                        error={tooShort}
                        helperText={tooShort ? 'The key looks too short. Copy the whole Pull API key.' : undefined}
                        sx={{ ...inputSx, flex: '1 1 260px', minWidth: 0 }}
                        slotProps={{
                            htmlInput: { spellCheck: false, 'data-1p-ignore': true },
                            input: {
                                endAdornment: (
                                    <InputAdornment position="end">
                                        <IconButton aria-label={show ? 'Hide the key' : 'Show the key'} onClick={() => setShow((v) => !v)} edge="end" size="small">
                                            {show ? <VisibilityOffOutlinedIcon fontSize="small" /> : <VisibilityOutlinedIcon fontSize="small" />}
                                        </IconButton>
                                    </InputAdornment>
                                ),
                            },
                        }}
                    />
                    <Button variant="outlined" sx={{ ...secondaryButtonSx, minHeight: 40 }} disabled={busy || !typed || tooShort} onClick={() => runTest(typed)}>
                        {test.isPending && typed ? 'Testing…' : 'Test'}
                    </Button>
                    <Button variant="contained" sx={{ ...primaryButtonSx, minHeight: 40 }} disabled={busy || !typed || tooShort} onClick={saveKey}>
                        {save.isPending ? 'Saving…' : 'Save key'}
                    </Button>
                </Box>
            )}
            <Typography sx={smallText}>IndiaMART allows one call every 5 minutes, tests included.</Typography>
            {result && (
                <Alert severity={result.ok ? 'success' : result.code === 'rate_limited' || result.code === 'unreachable' ? 'warning' : 'error'} sx={{ overflowWrap: 'anywhere' }}>
                    {result.message}
                </Alert>
            )}
            {error && (
                <Alert severity="error" sx={{ overflowWrap: 'anywhere' }}>
                    {error}
                </Alert>
            )}
            <ConfirmDeleteDialog open={confirmRemove} title="Remove the IndiaMART key?" confirmLabel="Remove" onConfirm={remove} onClose={() => setConfirmRemove(false)}>
                <Typography sx={{ fontSize: '0.85rem' }}>IndiaMART is switched off and no more enquiries are pulled. The leads already added stay.</Typography>
            </ConfirmDeleteDialog>
        </Box>
    );
}

const sameSettings = (a: IndiamartSettings, b: IndiamartSettings) => JSON.stringify(a) === JSON.stringify(b);

function SettingsSection({ connector, onSaved }: { connector: Connector; onSaved: (message: string) => void }) {
    const setup = connector.indiamart;
    const saved = setup?.settings ?? defaultIndiamartSettings();
    const { save } = useIndiamartMutations();
    const [draft, setDraft] = useState<IndiamartSettings>(saved);
    const [error, setError] = useState<string | null>(null);
    const categories = useDropdownOptions('shared_product_category', PRODUCT_CATEGORIES);
    // Grouped Admins, Managers, Team, each with its role tag (CRM-500).
    const activeUsers = useMemo(() => sortByUserTier(getCrmUsers().filter((u) => u.listed !== false && (!u.status || u.status === 'Active'))), []);
    const ownerUser = activeUsers.find((u) => u.username === draft.owner) ?? null;
    const dirty = !sameSettings(draft, saved);
    const rulesIncomplete = draft.productMap.some((r) => r.text.trim().length < 2 || !r.category);
    const noOwner = !draft.owner && !setup?.autoAssign;
    const patch = (next: Partial<IndiamartSettings>) => setDraft((d) => ({ ...d, ...next }));
    const setRule = (index: number, next: Partial<IndiamartSettings['productMap'][number]>) =>
        patch({ productMap: draft.productMap.map((r, i) => (i === index ? { ...r, ...next } : r)) });

    const submit = () => {
        setError(null);
        const settings = { ...draft, productMap: draft.productMap.map((r) => ({ text: r.text.trim(), category: r.category })) };
        save.mutate({ settings }, { onSuccess: () => onSaved('IndiaMART settings saved.'), onError: (err) => setError(errorMessage(err, 'Could not save the settings.')) });
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            <Typography sx={sectionTitle}>How enquiries become leads</Typography>
            <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 200px) minmax(0, 1fr)' }, alignItems: 'start' }}>
                <TextField select size="small" label="Pull every" value={draft.pullMinutes} onChange={(e) => patch({ pullMinutes: Number(e.target.value) })} sx={inputSx}>
                    {PULL_CHOICES.map((m) => (
                        <MenuItem key={m} value={m}>
                            {m} minutes
                        </MenuItem>
                    ))}
                </TextField>
                <Autocomplete
                    size="small"
                    options={activeUsers}
                    value={ownerUser}
                    getOptionLabel={(u) => u.name || u.username}
                    groupBy={(u) => userTierGroup(u)}
                    isOptionEqualToValue={(a, b) => a.username === b.username}
                    renderOption={(props, u) => userOptionRow(props, u.username, u.name || u.username, u)}
                    onChange={(_, u) => patch({ owner: u?.username ?? null })}
                    renderInput={(params) => (
                        <TextField
                            {...withUserRoleTag(params, ownerUser)}
                            label="Leads go to"
                            error={noOwner}
                            helperText={
                                setup?.autoAssign
                                    ? 'Auto-assignment is on: its rules pick the owner, and this person gets the leads they leave with nobody.'
                                    : 'Auto-assignment is off: every IndiaMART lead goes to this person.'
                            }
                            sx={inputSx}
                        />
                    )}
                />
            </Box>
            {draft.owner && !activeUsers.some((u) => u.username === draft.owner) && (
                <Alert severity="warning">{personName(draft.owner)} is no longer active. Pick someone else.</Alert>
            )}

            <Box>
                <Typography sx={{ ...smallText, fontWeight: 600, color: 'var(--crm-slate-900)' }}>Kinds of enquiry to add</Typography>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2 }}>
                    {INDIAMART_QUERY_TYPES.map((t) => {
                        const on = draft.queryTypes.includes(t);
                        return (
                            <FormControlLabel
                                key={t}
                                control={
                                    <Checkbox
                                        size="small"
                                        checked={on}
                                        disabled={on && draft.queryTypes.length === 1}
                                        onChange={(e) => patch({ queryTypes: INDIAMART_QUERY_TYPES.filter((x) => (x === t ? e.target.checked : draft.queryTypes.includes(x))) })}
                                    />
                                }
                                label={<Typography sx={{ fontSize: '0.84rem' }}>{INDIAMART_QUERY_TYPE_LABELS[t]}</Typography>}
                            />
                        );
                    })}
                </Box>
                <Typography sx={smallText}>Kinds left out are listed in the run log as not added.</Typography>
            </Box>

            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                <Typography sx={{ ...smallText, fontWeight: 600, color: 'var(--crm-slate-900)' }}>Product Category</Typography>
                <Typography sx={smallText}>
                    The first rule whose text appears in the enquiry&apos;s product, IndiaMART category or subject sets the lead&apos;s Product Category. With no match, a product named
                    exactly like a category gets it; otherwise it stays blank.
                </Typography>
                {draft.productMap.map((rule, i) => (
                    <Box key={i} sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: { xs: 'wrap', sm: 'nowrap' } }}>
                        <TextField
                            size="small"
                            label="Text in the product"
                            value={rule.text}
                            onChange={(e) => setRule(i, { text: e.target.value })}
                            error={rule.text.trim().length > 0 && rule.text.trim().length < 2}
                            slotProps={{ htmlInput: { maxLength: 100 } }}
                            sx={{ ...inputSx, flex: '1 1 200px', minWidth: 0 }}
                        />
                        <Autocomplete
                            size="small"
                            options={categories}
                            value={rule.category || null}
                            onChange={(_, v) => setRule(i, { category: v ?? '' })}
                            sx={{ flex: '1 1 200px', minWidth: 0 }}
                            renderInput={(params) => <TextField {...params} label="Product Category" sx={inputSx} />}
                        />
                        <Tooltip title="Remove rule">
                            <IconButton aria-label="Remove rule" sx={deleteIconButtonSx} onClick={() => patch({ productMap: draft.productMap.filter((_, j) => j !== i) })}>
                                <DeleteOutlineRoundedIcon fontSize="small" />
                            </IconButton>
                        </Tooltip>
                    </Box>
                ))}
                <Button
                    variant="outlined"
                    startIcon={<AddRoundedIcon />}
                    sx={{ ...secondaryButtonSx, minHeight: 40, alignSelf: 'flex-start' }}
                    disabled={draft.productMap.length >= PRODUCT_MAP_MAX}
                    onClick={() => patch({ productMap: [...draft.productMap, { text: '', category: '' }] })}
                >
                    Add rule
                </Button>
            </Box>
            <Typography sx={smallText}>
                Every lead gets Lead Source IndiaMART, Status New, the buyer&apos;s message in its Description and a call 30 business minutes on. When the buyer matches an existing
                record (duplicate rules), the enquiry becomes a note on it instead.
            </Typography>
            {error && (
                <Alert severity="error" sx={{ overflowWrap: 'anywhere' }}>
                    {error}
                </Alert>
            )}
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                <Button variant="outlined" sx={{ ...secondaryButtonSx, minHeight: 40 }} disabled={!dirty || save.isPending} onClick={() => setDraft(saved)}>
                    Discard changes
                </Button>
                <Button variant="contained" sx={{ ...primaryButtonSx, minHeight: 40 }} disabled={!dirty || save.isPending || rulesIncomplete} onClick={submit}>
                    {save.isPending ? 'Saving…' : 'Save settings'}
                </Button>
            </Box>
        </Box>
    );
}

/**
 * IndiaMART (INT-01): the Pull API key (sealed on the server, never shown again), how enquiries become leads, and the
 * run log of every pull.
 */
export function IndiamartDialog({ connector, initialTab, onClose, onSaved }: { connector: Connector; initialTab: IndiamartTab; onClose: () => void; onSaved: (message: string) => void }) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const [tab, setTab] = useState<IndiamartTab>(initialTab);
    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="md" fullScreen={phone} slotProps={{ paper: { sx: phone ? undefined : phoneDialogPaperSx } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>IndiaMART</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <PillTabs<IndiamartTab>
                    items={[
                        { key: 'setup', label: 'Set-up', icon: <TuneRoundedIcon sx={{ fontSize: 18 }} /> },
                        { key: 'log', label: 'Run log', icon: <HistoryRoundedIcon sx={{ fontSize: 18 }} /> },
                    ]}
                    value={tab}
                    onChange={setTab}
                />
                {tab === 'setup' ? (
                    <>
                        <KeySection connector={connector} onSaved={onSaved} />
                        <SettingsSection key={JSON.stringify(connector.indiamart?.settings)} connector={connector} onSaved={onSaved} />
                    </>
                ) : (
                    <IndiamartRunLog />
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button variant="outlined" sx={{ ...secondaryButtonSx, minHeight: 40 }} onClick={onClose}>
                    Close
                </Button>
            </DialogActions>
        </Dialog>
    );
}
