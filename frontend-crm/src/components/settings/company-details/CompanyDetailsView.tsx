'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Skeleton, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ApartmentOutlinedIcon from '@mui/icons-material/ApartmentOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { AppToast } from '@/components/common/AppToast';
import { Badge, EmptyState, errorMessage, panelHeaderSx, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useCompanies, useMakePrincipalCompany, useSetCompanyActive } from '@/hooks/queries/useCompanySettings';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { usePdfTemplates } from '@/hooks/queries/usePdfTemplates';
import { findCrmUser } from '@/services/masterData.store';
import type { Company, CompanyKind } from '@/types/companySettings.types';
import { fmtInstant } from '@/utils/formats';
import { CompanyFormDialog } from './CompanyFormDialog';
import { CompanyProfilePanel } from './CompanyProfilePanel';

const buttonSize = { minHeight: 40 } as const;
const smallButtonSx = { ...secondaryButtonSx, minHeight: 36, fontSize: '0.78rem' } as const;
const labelSx = { fontSize: '0.7rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' } as const;
const valueSx = { fontSize: '0.82rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere', whiteSpace: 'pre-line' } as const;

type ConfirmAction = { kind: 'principal' | 'deactivate'; company: Company } | null;

function LoadingState() {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }} aria-busy="true">
            <Skeleton variant="rounded" height={84} sx={{ borderRadius: '12px' }} />
            <Skeleton variant="rounded" height={220} sx={{ borderRadius: '12px' }} />
            <Skeleton variant="rounded" height={160} sx={{ borderRadius: '12px' }} />
        </Box>
    );
}

function Detail({ label, value }: { label: string; value: string }) {
    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography sx={labelSx}>{label}</Typography>
            <Typography sx={{ ...valueSx, ...(value ? {} : { color: 'var(--mui-palette-text-muted)' }) }}>{value || 'Not set'}</Typography>
        </Box>
    );
}

/** "HDFC Bank ••••5678 (default)" per active account, one per line; inactive ones counted. */
function bankSummary(company: Company): string {
    const active = company.bankAccounts.filter((a) => a.isActive);
    const inactive = company.bankAccounts.length - active.length;
    const lines = active.map((a) => `${a.bankName} ••••${a.accountNo.slice(-4)}${a.isDefault ? ' (default)' : ''}`);
    if (inactive > 0) lines.push(`${inactive} inactive`);
    return lines.join('\n');
}

/** One company's details: name, tax ids, contact, address and bank accounts. */
function CompanyCard({
    company,
    busy,
    onEdit,
    onToggleActive,
    onMakePrincipal,
}: {
    company: Company;
    busy: boolean;
    onEdit: () => void;
    onToggleActive?: () => void;
    onMakePrincipal?: () => void;
}) {
    const changedBy = company.updatedBy ? findCrmUser(company.updatedBy)?.name || company.updatedBy : null;
    const changedAt = fmtInstant(company.updatedAt);
    const cityLine = [company.city, company.postalCode].filter(Boolean).join(' - ');
    const address = [company.address, cityLine, company.state].filter(Boolean).join('\n');
    // An unset or no longer active template prints with the default one.
    const templates = usePdfTemplates({ module: 'QUOTATION' });
    const pdfTemplate = templates.data?.find((t) => t.id === company.quotationPdfTemplateId)?.name ?? 'Default template';
    return (
        <Box
            sx={{
                border: '1px solid var(--mui-palette-border-main)',
                borderRadius: '10px',
                backgroundColor: 'var(--mui-palette-background-paper)',
                p: { xs: 1.5, md: 2 },
                minWidth: 0,
                opacity: company.isActive ? 1 : 0.75,
            }}
        >
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, mb: 1.5 }}>
                <Typography component="h3" sx={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--crm-slate-900)', minWidth: 0, overflowWrap: 'anywhere', flex: '1 1 200px' }}>
                    {company.companyName}
                </Typography>
                <Badge tone={company.kind === 'principal' ? 'custom' : 'neutral'}>{company.kind === 'principal' ? 'Principal' : 'Branch'}</Badge>
                {!company.isActive && <Badge tone="locked">Inactive</Badge>}
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', md: 'repeat(3, minmax(0, 1fr))' }, gap: 1.5 }}>
                <Detail label="GSTIN" value={company.gstin} />
                <Detail label="PAN" value={company.pan} />
                <Detail label="State" value={company.state} />
                <Detail label="Phone" value={company.phone} />
                <Detail label="Email" value={company.email} />
                <Detail label="Website" value={company.website} />
                <Box sx={{ gridColumn: '1 / -1' }}>
                    <Detail label="Address" value={address} />
                </Box>
                <Box sx={{ gridColumn: '1 / -1' }}>
                    <Detail label="Bank Accounts" value={bankSummary(company)} />
                </Box>
                <Box sx={{ gridColumn: '1 / -1' }}>
                    <Detail label="Quotation PDF Template" value={pdfTemplate} />
                </Box>
            </Box>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, mt: 1.5 }}>
                <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', flex: '1 1 200px' }}>
                    {changedBy || changedAt ? `Last changed${changedBy ? ` by ${changedBy}` : ''}${changedAt ? ` on ${changedAt}` : ''}` : ''}
                </Typography>
                {onMakePrincipal && company.isActive && (
                    <Button variant="outlined" size="small" sx={smallButtonSx} disabled={busy} onClick={onMakePrincipal}>
                        Make principal
                    </Button>
                )}
                {onToggleActive && (
                    <Button variant="outlined" size="small" sx={smallButtonSx} disabled={busy} onClick={onToggleActive}>
                        {company.isActive ? 'Deactivate' : 'Activate'}
                    </Button>
                )}
                <Button variant="outlined" size="small" sx={smallButtonSx} startIcon={<EditOutlinedIcon sx={{ fontSize: 16 }} />} disabled={busy} onClick={onEdit}>
                    Edit
                </Button>
            </Box>
        </Box>
    );
}

/**
 * Admin › Company Details (Jira CRM-195): the company profile (logo, financial year, time zone; ORG-01), our principal company (head office) and branch companies. Each company is an
 * Issuing Company option on quotations, whose PDF prints that company's details. The principal company's State is the
 * Company State: line items (Jira CRM-111) charge IGST to a customer in another state and CGST + SGST within it.
 */
export function CompanyDetailsView() {
    const query = useCompanies();
    const setActive = useSetCompanyActive();
    const makePrincipal = useMakePrincipalCompany();
    // Re-renders once the user directory loads, so "Last changed by" shows the admin's name.
    useMasterData();
    const [dialog, setDialog] = useState<{ open: boolean; company: Company | null }>({ open: false, company: null });
    const [confirm, setConfirm] = useState<ConfirmAction>(null);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });
    const busy = setActive.isPending || makePrincipal.isPending;

    if (query.isPending) return <LoadingState />;
    if (query.isError || !query.data) {
        return (
            <Alert
                severity="error"
                sx={{ borderRadius: '10px', alignItems: 'center' }}
                action={
                    <Button size="small" variant="outlined" sx={{ ...secondaryButtonSx, ...buttonSize }} onClick={() => void query.refetch()} disabled={query.isFetching}>
                        Try again
                    </Button>
                }
            >
                {errorMessage(query.error, 'Could not load company details.')}
            </Alert>
        );
    }

    const companies = query.data;
    const principal = companies.find((c) => c.kind === 'principal') ?? null;
    const branches = companies.filter((c) => c.kind !== 'principal');
    const newKind: CompanyKind = principal ? 'branch' : 'principal';
    const notify = (message: string, severity: 'success' | 'error' = 'success') => setToast({ open: true, message, severity });

    const toggleActive = async (company: Company) => {
        try {
            await setActive.mutateAsync({ id: company.id, isActive: !company.isActive });
            notify(company.isActive ? `${company.companyName} deactivated.` : `${company.companyName} activated.`);
        } catch (err) {
            notify(errorMessage(err, 'Could not change the company.'), 'error');
        }
    };

    const runConfirm = async () => {
        if (!confirm) return;
        const { kind, company } = confirm;
        try {
            if (kind === 'principal') {
                await makePrincipal.mutateAsync(company.id);
                notify(`${company.companyName} is now the principal company.`);
            } else {
                await setActive.mutateAsync({ id: company.id, isActive: false });
                notify(`${company.companyName} deactivated.`);
            }
        } catch (err) {
            notify(errorMessage(err, 'Could not change the company.'), 'error');
        } finally {
            setConfirm(null);
        }
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            {/* Header */}
            <Box sx={{ ...surfaceSx, p: { xs: 2, md: 2.5 }, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2 }}>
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
                    <ApartmentOutlinedIcon />
                </Box>
                <Box sx={{ flex: 1, minWidth: { xs: 0, sm: 220 }, flexBasis: { xs: 'calc(100% - 56px)', sm: 'auto' } }}>
                    <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)' }}>
                        Company Details
                    </Typography>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25 }}>
                        Your logo, financial year, principal company and branch companies. Quotations are issued from one of them and print its details.
                    </Typography>
                </Box>
                <Button
                    variant="contained"
                    sx={{ ...primaryButtonSx, ...buttonSize, width: { xs: '100%', sm: 'auto' } }}
                    startIcon={<AddIcon />}
                    onClick={() => setDialog({ open: true, company: null })}
                >
                    {principal ? 'Add Branch' : 'Add Principal Company'}
                </Button>
            </Box>

            {principal?.state ? (
                <Alert severity="success" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    Company State is {principal.state} (the principal company&apos;s State). Customers in another state are charged IGST; customers in{' '}
                    {principal.state} are charged CGST + SGST.
                </Alert>
            ) : (
                <Alert severity="info" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    No Company State yet. Line items show a single GST line until the principal company&apos;s State is saved; then they split it into IGST or
                    CGST + SGST.
                </Alert>
            )}

            <CompanyProfilePanel notify={notify} />

            {/* Principal company */}
            <Box component="section" aria-labelledby="company-details-principal-title" sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                <Box sx={panelHeaderSx}>
                    <Typography id="company-details-principal-title" component="h2" sx={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>
                        Principal Company
                    </Typography>
                    <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                        The head office: the default Issuing Company, and its State decides GST.
                    </Typography>
                </Box>
                <Box sx={{ p: { xs: 1.5, md: 2 } }}>
                    {principal ? (
                        <CompanyCard company={principal} busy={busy} onEdit={() => setDialog({ open: true, company: principal })} />
                    ) : (
                        <EmptyState
                            icon={<ApartmentOutlinedIcon />}
                            title="No principal company yet"
                            description="Add your head office's details. It becomes the default Issuing Company on quotations."
                            action={
                                <Button variant="contained" sx={{ ...primaryButtonSx, ...buttonSize }} startIcon={<AddIcon />} onClick={() => setDialog({ open: true, company: null })}>
                                    Add Principal Company
                                </Button>
                            }
                        />
                    )}
                </Box>
            </Box>

            {/* Branch companies */}
            <Box component="section" aria-labelledby="company-details-branches-title" sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                <Box sx={panelHeaderSx}>
                    <Typography id="company-details-branches-title" component="h2" sx={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>
                        Branch Companies{branches.length ? ` (${branches.length})` : ''}
                    </Typography>
                    <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                        Inactive branches leave the Issuing Company list; quotations already issued from them keep them.
                    </Typography>
                </Box>
                <Box sx={{ p: { xs: 1.5, md: 2 }, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                    {branches.length === 0 ? (
                        <EmptyState
                            title="No branch companies"
                            description={principal ? 'Add a branch company to issue quotations from it.' : 'Add the principal company first.'}
                            action={
                                principal ? (
                                    <Button variant="outlined" sx={{ ...secondaryButtonSx, ...buttonSize }} startIcon={<AddIcon />} onClick={() => setDialog({ open: true, company: null })}>
                                        Add Branch
                                    </Button>
                                ) : undefined
                            }
                        />
                    ) : (
                        branches.map((branch) => (
                            <CompanyCard
                                key={branch.id}
                                company={branch}
                                busy={busy}
                                onEdit={() => setDialog({ open: true, company: branch })}
                                onToggleActive={() => (branch.isActive ? setConfirm({ kind: 'deactivate', company: branch }) : void toggleActive(branch))}
                                onMakePrincipal={() => setConfirm({ kind: 'principal', company: branch })}
                            />
                        ))
                    )}
                </Box>
            </Box>

            <CompanyFormDialog
                open={dialog.open}
                company={dialog.company}
                newKind={newKind}
                onClose={() => setDialog({ open: false, company: null })}
                onSaved={(saved, created) => {
                    setDialog({ open: false, company: null });
                    notify(created ? `${saved.companyName} added.` : `${saved.companyName} saved.`);
                }}
            />

            <Dialog
                open={Boolean(confirm)}
                onClose={busy ? undefined : () => setConfirm(null)}
                maxWidth="xs"
                fullWidth
                slotProps={{ paper: { sx: { borderRadius: '12px', m: { xs: 1.5, sm: 4 }, width: { xs: 'calc(100% - 24px)', sm: undefined } } } }}
            >
                <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>
                    {confirm?.kind === 'principal' ? 'Make principal company?' : 'Deactivate branch?'}
                </DialogTitle>
                <DialogContent sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-600)' }}>
                    {confirm?.kind === 'principal'
                        ? `${confirm.company.companyName} becomes the principal company and the default Issuing Company, and its State (${confirm.company.state || 'not set'}) becomes the Company State for GST. ${principal?.companyName ?? 'The current principal company'} becomes a branch.`
                        : `${confirm?.company.companyName ?? ''} leaves the Issuing Company list on new quotations. Quotations already issued from it keep it.`}
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                    <Button variant="outlined" sx={{ ...secondaryButtonSx, ...buttonSize }} disabled={busy} onClick={() => setConfirm(null)}>
                        Cancel
                    </Button>
                    <Button variant="contained" sx={{ ...primaryButtonSx, ...buttonSize }} disabled={busy} onClick={() => void runConfirm()}>
                        {confirm?.kind === 'principal' ? 'Make principal' : 'Deactivate'}
                    </Button>
                </DialogActions>
            </Dialog>

            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
