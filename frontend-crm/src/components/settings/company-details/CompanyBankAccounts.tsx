'use client';

import React, { useMemo, useState } from 'react';
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, MenuItem, Switch, TextField, Tooltip, Typography } from '@mui/material';
import AccountBalanceOutlinedIcon from '@mui/icons-material/AccountBalanceOutlined';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { SectionCard } from '@/components/forms/SectionCard';
import { DragHandle, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useDragReorder } from '@/components/settings/form-customization/useDragReorder';
import { ACCOUNT_TYPES } from '@/config/constants';
import { FIELD_MAX_LENGTH } from '@/config/fieldLimits';
import type { SaveBankAccountPayload } from '@/types/companySettings.types';

/** An account while the company form is open: `key` tells rows apart (stored accounts keep their `id`). */
export interface BankAccountDraft extends SaveBankAccountPayload {
    key: string;
}

/** The account as the API takes it (`id` only for a stored account). */
export const draftToPayload = (a: BankAccountDraft): SaveBankAccountPayload => ({
    ...(a.id ? { id: a.id } : {}),
    accountName: a.accountName,
    bankName: a.bankName,
    accountNo: a.accountNo,
    ifscCode: a.ifscCode,
    typeOfAccount: a.typeOfAccount,
    bankAddress: a.bankAddress,
    upiId: a.upiId,
    swiftCode: a.swiftCode,
    isDefault: a.isDefault,
    isActive: a.isActive,
});

/** Most bank accounts a company keeps (MAX_BANK_ACCOUNTS in backend-crm company.validator.ts). */
export const MAX_BANK_ACCOUNTS = 20;

const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const ACCOUNT_NO_REGEX = /^[A-Za-z0-9]{6,18}$/;
const UPI_ID_REGEX = /^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{1,63}$/;
const SWIFT_CODE_REGEX = /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/;

const EMPTY_ACCOUNT: SaveBankAccountPayload = {
    accountName: '',
    bankName: '',
    accountNo: '',
    ifscCode: '',
    typeOfAccount: '',
    bankAddress: '',
    upiId: '',
    swiftCode: '',
    isDefault: false,
    isActive: true,
};

type AccountField = keyof Omit<SaveBankAccountPayload, 'id' | 'isDefault' | 'isActive'>;
type AccountErrors = Partial<Record<AccountField, string>>;

/** The same checks as the server (company.validator.ts `bankAccountSchema`). */
function validateAccount(values: SaveBankAccountPayload, others: readonly SaveBankAccountPayload[]): AccountErrors {
    const errors: AccountErrors = {};
    if (!values.accountName.trim()) errors.accountName = 'Account Name is required.';
    if (!values.bankName.trim()) errors.bankName = 'Bank Name is required.';
    const accountNo = values.accountNo.trim();
    if (!accountNo) errors.accountNo = 'Account No is required.';
    else if (!ACCOUNT_NO_REGEX.test(accountNo)) errors.accountNo = `Account No must be 6 to ${FIELD_MAX_LENGTH.bankAccount} letters or digits, without spaces.`;
    else if (others.some((o) => o.accountNo.trim().toUpperCase() === accountNo.toUpperCase() && o.ifscCode.trim().toUpperCase() === values.ifscCode.trim().toUpperCase()))
        errors.accountNo = 'This account is already in the list.';
    if (!values.ifscCode.trim()) errors.ifscCode = 'IFSC Code is required.';
    else if (!IFSC_REGEX.test(values.ifscCode.trim().toUpperCase())) errors.ifscCode = 'Must be a valid 11-character IFSC code (e.g. SBIN0001234).';
    if (!values.bankAddress.trim()) errors.bankAddress = 'Bank Address is required.';
    if (values.upiId.trim() && !UPI_ID_REGEX.test(values.upiId.trim())) errors.upiId = 'Enter a UPI ID such as nandini@hdfcbank.';
    if (values.swiftCode.trim() && !SWIFT_CODE_REGEX.test(values.swiftCode.trim().toUpperCase())) errors.swiftCode = 'Must be an 8 or 11-character SWIFT code (e.g. HDFCINBBXXX).';
    return errors;
}

/** One active account is the default: the first marked, else the first active one (the server does the same). */
export function withOneDefault<T extends { isDefault: boolean; isActive: boolean }>(accounts: readonly T[]): T[] {
    const marked = accounts.findIndex((a) => a.isActive && a.isDefault);
    const chosen = marked >= 0 ? marked : accounts.findIndex((a) => a.isActive);
    return accounts.map((a, index) => (a.isDefault === (index === chosen) ? a : { ...a, isDefault: index === chosen }));
}

const masked = (accountNo: string) => (accountNo.length > 4 ? `••••${accountNo.slice(-4)}` : accountNo);

const chipSx = { height: 20, fontSize: '0.66rem', fontWeight: 700, '& .MuiChip-label': { px: 0.75 } } as const;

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

const removeSx = {
    ...iconButtonSx,
    '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
} as const;

export interface CompanyBankAccountsProps {
    accounts: BankAccountDraft[];
    onChange: (accounts: BankAccountDraft[]) => void;
    disabled?: boolean;
}

/**
 * The company's bank accounts in the Edit company dialog (Jira CRM-350): drag the grip (or Alt + ↑ / ↓) to reorder,
 * Add / Edit in a small dialog, one default. Saved with the company.
 */
export function CompanyBankAccounts({ accounts, onChange, disabled }: CompanyBankAccountsProps) {
    const [editing, setEditing] = useState<BankAccountDraft | 'new' | null>(null);
    const rows = useMemo(() => accounts.map((a) => ({ ...a, id: a.key })), [accounts]);
    const canDrag = !disabled && rows.length > 1;
    const { orderedItems, getRowDragProps } = useDragReorder({
        items: rows,
        canDrag,
        onReorder: (keys: string[]) => {
            const byKey = new Map(accounts.map((a) => [a.key, a]));
            onChange(withOneDefault(keys.map((k) => byKey.get(k)).filter((a): a is BankAccountDraft => Boolean(a))));
        },
    });

    const save = (values: SaveBankAccountPayload) => {
        const current = editing;
        let next: BankAccountDraft[];
        if (current === 'new') {
            next = [...accounts, { ...values, key: `new-${Date.now()}-${accounts.length}` }];
        } else if (current) {
            next = accounts.map((a) => (a.key === current.key ? { ...a, ...values } : a));
        } else return;
        const savedKey = current === 'new' ? next[next.length - 1].key : current.key;
        // Marking this one default clears the others.
        if (values.isDefault && values.isActive) next = next.map((a) => (a.key === savedKey ? a : { ...a, isDefault: false }));
        onChange(withOneDefault(next));
        setEditing(null);
    };

    const remove = (key: string) => onChange(withOneDefault(accounts.filter((a) => a.key !== key)));

    return (
        <SectionCard
            label="Bank Accounts"
            icon={<AccountBalanceOutlinedIcon />}
            action={
                <Button
                    size="small"
                    variant="outlined"
                    startIcon={<AddRoundedIcon sx={{ fontSize: 16 }} />}
                    onClick={() => setEditing('new')}
                    disabled={disabled || accounts.length >= MAX_BANK_ACCOUNTS}
                    sx={{ ...secondaryButtonSx, minHeight: 32 }}
                >
                    Add account
                </Button>
            }
            sx={{ gridColumn: '1 / -1', mt: 0 }}
        >
            {accounts.length === 0 ? (
                <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.5 }}>
                    No bank accounts yet. Add one to print it on quotations with the PDF template&apos;s Bank Details block.
                </Typography>
            ) : (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {orderedItems.map((a) => (
                        <Box
                            key={a.key}
                            {...getRowDragProps(a)}
                            sx={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 1,
                                p: 1,
                                borderRadius: '10px',
                                border: '1px solid var(--mui-palette-border-main)',
                                backgroundColor: a.isActive ? 'var(--mui-palette-background-paper)' : 'var(--mui-palette-background-subtle)',
                                minWidth: 0,
                            }}
                        >
                            <DragHandle disabled={!canDrag} title="Drag to reorder" />
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                                    <Typography sx={{ fontSize: '0.84rem', fontWeight: 700, color: a.isActive ? 'var(--crm-slate-900)' : 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                                        {a.bankName} {masked(a.accountNo)}
                                    </Typography>
                                    {a.isDefault && (
                                        <Chip
                                            label="Default"
                                            size="small"
                                            sx={{ ...chipSx, color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)', border: '1px solid var(--mui-palette-primary-softBorder)' }}
                                        />
                                    )}
                                    {!a.isActive && <Chip label="Inactive" size="small" sx={{ ...chipSx, color: 'var(--mui-palette-text-secondary)', backgroundColor: 'var(--mui-palette-background-hover)' }} />}
                                </Box>
                                <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                                    {[a.accountName, a.ifscCode && `IFSC ${a.ifscCode.toUpperCase()}`, a.typeOfAccount].filter(Boolean).join(' · ')}
                                </Typography>
                            </Box>
                            <Tooltip title="Edit account" arrow>
                                <span>
                                    <IconButton size="small" aria-label={`Edit ${a.bankName} account`} onClick={() => setEditing(a)} disabled={disabled} sx={iconButtonSx}>
                                        <EditOutlinedIcon sx={{ fontSize: 17 }} />
                                    </IconButton>
                                </span>
                            </Tooltip>
                            <Tooltip title="Remove account" arrow>
                                <span>
                                    <IconButton size="small" aria-label={`Remove ${a.bankName} account`} onClick={() => remove(a.key)} disabled={disabled} sx={removeSx}>
                                        <DeleteOutlineRoundedIcon sx={{ fontSize: 17 }} />
                                    </IconButton>
                                </span>
                            </Tooltip>
                        </Box>
                    ))}
                    <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-muted)', lineHeight: 1.5 }}>
                        Drag the grip to reorder (Alt + ↑ / ↓ from the keyboard). Changes are saved with the company.
                    </Typography>
                </Box>
            )}
            {editing && (
                <BankAccountDialog
                    initial={editing === 'new' ? { ...EMPTY_ACCOUNT, isDefault: !accounts.some((a) => a.isActive) } : editing}
                    others={accounts.filter((a) => editing === 'new' || a.key !== editing.key)}
                    isNew={editing === 'new'}
                    onCancel={() => setEditing(null)}
                    onSave={save}
                />
            )}
        </SectionCard>
    );
}

function BankAccountDialog({
    initial,
    others,
    isNew,
    onCancel,
    onSave,
}: {
    initial: SaveBankAccountPayload;
    others: readonly SaveBankAccountPayload[];
    isNew: boolean;
    onCancel: () => void;
    onSave: (values: SaveBankAccountPayload) => void;
}) {
    const [values, setValues] = useState<SaveBankAccountPayload>(() => ({ ...EMPTY_ACCOUNT, ...initial }));
    const [errors, setErrors] = useState<AccountErrors>({});

    const set = (key: AccountField, value: string) => {
        setValues((v) => ({ ...v, [key]: value }));
        setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));
    };

    const submit = () => {
        const found = validateAccount(values, others);
        setErrors(found);
        if (Object.values(found).some(Boolean)) return;
        const trimmed = { ...values };
        for (const key of Object.keys(EMPTY_ACCOUNT) as (keyof SaveBankAccountPayload)[]) {
            const value = trimmed[key];
            if (typeof value === 'string') (trimmed as Record<string, unknown>)[key] = value.trim();
        }
        trimmed.ifscCode = trimmed.ifscCode.toUpperCase();
        trimmed.swiftCode = trimmed.swiftCode.toUpperCase();
        trimmed.accountNo = trimmed.accountNo.toUpperCase();
        trimmed.upiId = trimmed.upiId.toLowerCase();
        onSave(trimmed);
    };

    const text = (key: AccountField, label: string, props: Partial<React.ComponentProps<typeof TextField>> & { maxLength?: number; upper?: boolean } = {}) => {
        const { maxLength, upper, ...rest } = props;
        return (
            <TextField
                label={label}
                size="small"
                fullWidth
                value={values[key]}
                onChange={(e) => set(key, e.target.value)}
                error={Boolean(errors[key])}
                helperText={errors[key] || rest.helperText}
                sx={inputSx}
                {...rest}
                slotProps={{ htmlInput: { maxLength, ...(upper ? { style: { textTransform: 'uppercase' } } : {}) } }}
            />
        );
    };

    return (
        <Dialog
            open
            onClose={onCancel}
            fullWidth
            maxWidth="sm"
            scroll="paper"
            slotProps={{ paper: { sx: { borderRadius: '12px', m: { xs: 1.5, sm: 4 }, width: { xs: 'calc(100% - 24px)', sm: undefined } } } }}
        >
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>{isNew ? 'Add Bank Account' : 'Edit Bank Account'}</DialogTitle>
            <DialogContent dividers>
                <Box
                    component="form"
                    noValidate
                    onSubmit={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        submit();
                    }}
                    sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2, pt: 0.5 }}
                >
                    <Box sx={{ gridColumn: '1 / -1' }}>{text('accountName', 'Account Name', { required: true, autoFocus: true, placeholder: 'e.g. Nandini Infosys Pvt. Ltd.', maxLength: FIELD_MAX_LENGTH.organizationName })}</Box>
                    {text('bankName', 'Bank Name', { required: true, placeholder: 'e.g. HDFC Bank, ICICI Bank, SBI', maxLength: FIELD_MAX_LENGTH.personName })}
                    <TextField
                        select
                        label="Type Of Account"
                        size="small"
                        fullWidth
                        value={values.typeOfAccount}
                        onChange={(e) => set('typeOfAccount', e.target.value)}
                        sx={inputSx}
                    >
                        <MenuItem value="">
                            <em>None</em>
                        </MenuItem>
                        {[...ACCOUNT_TYPES, ...(values.typeOfAccount && !ACCOUNT_TYPES.includes(values.typeOfAccount) ? [values.typeOfAccount] : [])].map((type) => (
                            <MenuItem key={type} value={type}>
                                {type}
                            </MenuItem>
                        ))}
                    </TextField>
                    {text('accountNo', 'Account No', { required: true, placeholder: 'e.g. 50200012345678', maxLength: FIELD_MAX_LENGTH.bankAccount, inputMode: 'numeric' })}
                    {text('ifscCode', 'IFSC Code', { required: true, placeholder: 'e.g. HDFC0001234', maxLength: FIELD_MAX_LENGTH.ifsc, upper: true })}
                    <Box sx={{ gridColumn: '1 / -1' }}>{text('bankAddress', 'Bank Address', { required: true, placeholder: 'e.g. Sector 14 Branch, Gurugram, Haryana - 122001', maxLength: FIELD_MAX_LENGTH.address })}</Box>
                    {text('upiId', 'UPI ID', { placeholder: 'e.g. nandini@hdfcbank', maxLength: 100 })}
                    {text('swiftCode', 'SWIFT Code', { placeholder: 'e.g. HDFCINBBXXX', maxLength: 11, upper: true, helperText: 'For payments from abroad' })}
                    <Box sx={{ gridColumn: '1 / -1', display: 'flex', flexWrap: 'wrap', gap: { xs: 0.5, sm: 3 } }}>
                        <FormControlLabel
                            control={<Switch checked={values.isDefault && values.isActive} disabled={!values.isActive} onChange={(e) => setValues((v) => ({ ...v, isDefault: e.target.checked }))} />}
                            label={<Typography sx={{ fontSize: '0.82rem' }}>Default account</Typography>}
                        />
                        <FormControlLabel
                            control={<Switch checked={values.isActive} onChange={(e) => setValues((v) => ({ ...v, isActive: e.target.checked, isDefault: e.target.checked ? v.isDefault : false }))} />}
                            label={<Typography sx={{ fontSize: '0.82rem' }}>Active</Typography>}
                        />
                    </Box>
                    <Typography sx={{ gridColumn: '1 / -1', fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.5 }}>
                        The default account prints in the PDF&apos;s Bank Details block and Company Bank fields. Inactive accounts never print.
                    </Typography>
                    <button type="submit" hidden aria-hidden tabIndex={-1} />
                </Box>
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" sx={{ ...secondaryButtonSx, minHeight: 40 }} onClick={onCancel}>
                    Cancel
                </Button>
                <Button variant="contained" sx={{ ...primaryButtonSx, minHeight: 40 }} onClick={submit}>
                    {isNew ? 'Add' : 'Done'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
