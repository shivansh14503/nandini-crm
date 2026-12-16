'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
    Alert,
    Box,
    Button,
    Checkbox,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    LinearProgress,
    MenuItem,
    Step,
    StepLabel,
    Stepper,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import { ColumnMappingStep } from '@/components/common/import/ColumnMappingStep';
import { FileUploadDropzone } from '@/components/common/import/FileUploadDropzone';
import { autoMapColumns, downloadSampleTemplate } from '@/components/common/import/importConfigs';
import { IMPORT_ERRORS_HEADER } from '@/components/common/import/importErrorsFile';
import { parseFile } from '@/components/common/import/parseFile';
import type { ColumnMapping, ImportEntityConfig, ParsedFile } from '@/components/common/import/types';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useAuth } from '@/context/AuthContext';
import { useAdminUsersMeta, useImportAdminUsers } from '@/hooks/queries/useUserAdmin';
import { ApiClientError } from '@/services/apiClient';
import { userAdminService } from '@/services/userAdmin.service';
import {
    MAX_USER_IMPORT_ROWS,
    USER_IMPORT_CELL_MAX_LENGTH,
    USER_IMPORT_CHUNK_SIZE,
    type UserImportRow,
    type UserImportRowResult,
    type UserImportRowValues,
} from '@/types/userAdmin.types';
import { adminGrantOf, mayManageRoleAreas } from '@/utils/adminRoles';
import { isSuperAdminRole } from '@/utils/roleAccess';
import { needsOtherDomain } from '@/validations/userAdmin.schema';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

/** Columns of the bulk add template: the user form's fields, Reports To by name / username / email. */
export const USER_IMPORT_CONFIG: ImportEntityConfig = {
    entity: 'users',
    singular: 'User',
    plural: 'Users',
    fields: [
        { key: 'firstName', label: 'First Name', required: true, aliases: ['name', 'first name', 'firstname', 'given name', 'first'], sample: ['Asha', 'Rahul'] },
        { key: 'lastName', label: 'Last Name', required: false, aliases: ['surname', 'last name', 'lastname', 'family name', 'last'], sample: ['Kulkarni', 'Mehta'] },
        {
            key: 'email',
            label: 'Email',
            required: true,
            aliases: ['work email', 'email address', 'e mail', 'email id', 'mail', 'official email'],
            sample: ['asha.kulkarni@yourcompany.com', 'rahul.mehta@yourcompany.com'],
            hint: 'Their invite to set a password is emailed here.',
        },
        {
            key: 'username',
            label: 'Username',
            required: false,
            aliases: ['user id', 'userid', 'login', 'login id', 'user name'],
            sample: ['', 'rahul.m'],
            hint: 'Blank: made from the name (asha.kulkarni). It can’t be changed later.',
        },
        { key: 'role', label: 'Role', required: false, aliases: ['user role', 'crm role', 'access role'], sample: ['', ''], hint: 'An Admin › Roles role. Blank: the role you pick on the next step.' },
        { key: 'department', label: 'Department', required: false, aliases: ['dept', 'team'], sample: ['Sales', 'Sales'] },
        { key: 'jobTitle', label: 'Job Title', required: false, aliases: ['designation', 'title', 'position'], sample: ['Sales Manager', 'Sales Executive'] },
        {
            key: 'reportsTo',
            label: 'Reports To',
            required: false,
            aliases: ['manager', 'reporting to', 'reports to', 'reporting manager', 'line manager', 'supervisor'],
            sample: ['', 'Asha Kulkarni'],
            hint: 'Username, email or full name of a current user, or of a person in a row above.',
        },
        { key: 'mobile', label: 'Mobile', required: true, aliases: ['phone', 'mobile number', 'mobile no', 'phone number', 'cell', 'contact number'], sample: ['9876543210', '+91 98765 43211'], hint: '10 digits get +91.' },
        { key: 'officePhone', label: 'Office Phone', required: false, aliases: ['office', 'landline', 'office number', 'work phone', 'office phone number'], sample: ['', ''] },
        {
            key: 'isGroupUser',
            label: 'Group User',
            required: false,
            aliases: ['shared login', 'group', 'group login', 'is group user', 'shared'],
            sample: ['No', 'No'],
            hint: 'Yes for a shared login (blank = No).',
        },
    ],
};

const STEPS = ['Upload File', 'Map Columns', 'Check Rows', 'Add Users', 'Results'];

type Pill = 'ready' | 'problem' | 'added' | 'inviteNotSent' | 'notAdded';
const PILL_STYLE: Record<Pill, { label: string; color: string; bg: string; border: string }> = {
    ready: { label: 'Ready', color: 'var(--mui-palette-success-main)', bg: 'var(--mui-palette-success-soft)', border: 'var(--mui-palette-success-softBorder)' },
    added: { label: 'Added', color: 'var(--mui-palette-success-main)', bg: 'var(--mui-palette-success-soft)', border: 'var(--mui-palette-success-softBorder)' },
    inviteNotSent: { label: 'Invite not sent', color: 'var(--crm-amber-700)', bg: 'var(--mui-palette-warning-soft)', border: 'var(--mui-palette-warning-softBorder)' },
    problem: { label: 'Problem', color: 'var(--mui-palette-error-main)', bg: 'var(--mui-palette-error-soft)', border: 'var(--mui-palette-error-softBorder)' },
    notAdded: { label: 'Not added', color: 'var(--mui-palette-error-main)', bg: 'var(--mui-palette-error-soft)', border: 'var(--mui-palette-error-softBorder)' },
};

const textBtnSx = { textTransform: 'none', fontWeight: 600, color: 'var(--crm-slate-600)', minHeight: 36 } as const;
const actionBtnSx = { ...primaryButtonSx, color: '#ffffff', minHeight: 36, '&.Mui-disabled': { background: 'var(--mui-palette-background-hover)', color: 'var(--mui-palette-text-muted)' } } as const;
const headCellSx = { fontSize: '0.68rem', fontWeight: 700, color: 'var(--mui-palette-text-secondary)', backgroundColor: 'var(--mui-palette-background-subtle)', whiteSpace: 'nowrap' } as const;
const cellSx = { fontSize: '0.78rem', color: 'var(--crm-slate-700)', overflowWrap: 'anywhere' } as const;
const noteSx = { fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.6 } as const;
const sectionTitleSx = { fontSize: '0.82rem', fontWeight: 700, color: 'var(--crm-slate-900)', ...sectionTitleCaseSx } as const;

function StatusPill({ kind, count }: { kind: Pill; count?: number }) {
    const s = PILL_STYLE[kind];
    return (
        <Box
            component="span"
            sx={{ display: 'inline-flex', px: 1, py: 0.25, borderRadius: '9999px', fontSize: '0.72rem', fontWeight: 700, whiteSpace: 'nowrap', color: s.color, backgroundColor: s.bg, border: `1px solid ${s.border}` }}
        >
            {count === undefined ? s.label : `${s.label}: ${count}`}
        </Box>
    );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const joinName = (v: UserImportRowValues) => [v.firstName, v.lastName].filter(Boolean).join(' ');
const byRow = (a: { rowNumber: number }, b: { rowNumber: number }) => a.rowNumber - b.rowNumber;

/** A check result made in the browser for a row the API would refuse whole (a cell over its 200 characters). */
function localProblem(row: UserImportRow, messages: string[]): UserImportRowResult {
    const v = row.values;
    return {
        rowNumber: row.rowNumber,
        outcome: 'error',
        username: v.username ?? null,
        fullName: joinName(v) || null,
        email: v.email ?? null,
        role: v.role ?? null,
        department: v.department ?? null,
        reportsTo: null,
        isGroupUser: false,
        errors: messages.map((message) => ({ field: 'row', message })),
    };
}

/**
 * The mapped rows: `rows` go to the API (blank cells left out); a row with a cell longer than the API takes is kept
 * back as a problem instead, so one stray cell can't fail the check of the whole file.
 */
function rowsFrom(parsed: ParsedFile, mapping: ColumnMapping): { rows: UserImportRow[]; tooLong: UserImportRowResult[] } {
    const rows: UserImportRow[] = [];
    const tooLong: UserImportRowResult[] = [];
    parsed.rows.forEach((raw, idx) => {
        const values: UserImportRowValues = {};
        const long: string[] = [];
        USER_IMPORT_CONFIG.fields.forEach((f) => {
            const header = mapping[f.key];
            const cell = header ? (raw[header] ?? '').trim() : '';
            if (!cell) return;
            values[f.key as keyof UserImportRowValues] = cell;
            if (cell.length > USER_IMPORT_CELL_MAX_LENGTH) long.push(`${f.label} is longer than ${USER_IMPORT_CELL_MAX_LENGTH} characters`);
        });
        // Line numbers as the spreadsheet shows them (the header is line 1).
        const row = { rowNumber: idx + 2, values };
        if (long.length > 0) tooLong.push(localProblem(row, long));
        else rows.push(row);
    });
    return { rows, tooLong };
}

/** Groups the batches of one add in the audit log (`crypto.randomUUID` needs HTTPS; a LAN address over HTTP lacks it). */
function newImportId(): string {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const problemText = (r: UserImportRowResult) => r.errors.map((e) => e.message).join(' · ');

/**
 * The request got no answer from the server (timed out, the connection dropped, a proxy gave up): the server may have
 * added the batch anyway. Sending it again with the same import id is safe (rows already added come back as added).
 */
const answerLost = (err: unknown) => !(err instanceof ApiClientError) || err.status === undefined || [408, 502, 504].includes(err.status);

const UNCERTAIN_REASON = 'Unknown: the server didn’t answer in time, so this person may already be added. Check the Users list before uploading this row again.';

const inviteProblem = (r: UserImportRowResult) =>
    r.invite?.error || (r.invite?.status === 'mail_disabled' ? 'Email sending is turned off.' : 'The invite email could not be sent.');

// Fixed colors on purpose: a spreadsheet file has no light / dark theme (as in `downloadImportErrors`).
const ERROR_FILL = 'FFFEE2E2';
const ERROR_TEXT = 'FF991B1B';
const ERROR_HEADER_FILL = 'FFFCA5A5';
const HEADER_FILL = 'FFF1F5F9';

/** The rows not added as an .xlsx: the file's own columns (fix and upload it again) plus a red Errors column. */
async function downloadNotAdded(parsed: ParsedFile, rows: { rowNumber: number; reason: string }[]): Promise<void> {
    const headers = parsed.headers;
    const data = rows.map(({ rowNumber, reason }) => {
        const raw = parsed.rows[rowNumber - 2] ?? {};
        return [...headers.map((h) => raw[h] ?? ''), reason];
    });
    // Loaded lazily so the spreadsheet library is only fetched when someone downloads.
    const { default: ExcelJS } = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Not added', { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.addRow([...headers, IMPORT_ERRORS_HEADER]);
    data.forEach((row) => sheet.addRow(row));
    const errorCol = headers.length + 1;
    const header = sheet.getRow(1);
    header.font = { bold: true };
    header.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
    });
    sheet.getColumn(errorCol).eachCell((cell, n) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: n === 1 ? ERROR_HEADER_FILL : ERROR_FILL } };
        cell.font = { bold: n === 1, color: { argb: ERROR_TEXT } };
        cell.alignment = { wrapText: true, vertical: 'top' };
    });
    headers.forEach((h, i) => {
        const longest = Math.max(h.length, ...data.map((row) => String(row[i]).length));
        sheet.getColumn(i + 1).width = Math.min(Math.max(longest + 2, 10), 40);
    });
    sheet.getColumn(errorCol).width = 60;

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${parsed.fileName.replace(/\.[^.]+$/, '') || 'users'}-not-added.xlsx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The check: every row with what it will become (username, role, manager) or its problems. */
function CheckedRows({ rows, valuesOf }: { rows: UserImportRowResult[]; valuesOf: (rowNumber: number) => UserImportRowValues }) {
    if (rows.length === 0) {
        return <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', py: 2, textAlign: 'center' }}>No rows here.</Typography>;
    }
    return (
        <TableContainer sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px', maxHeight: 360, overflowX: 'auto' }}>
            <Table size="small" stickyHeader sx={{ minWidth: 780 }}>
                <TableHead>
                    <TableRow>
                        <TableCell sx={headCellSx}>ROW</TableCell>
                        <TableCell sx={headCellSx}>NAME</TableCell>
                        <TableCell sx={headCellSx}>EMAIL</TableCell>
                        <TableCell sx={headCellSx}>USERNAME</TableCell>
                        <TableCell sx={headCellSx}>ROLE</TableCell>
                        <TableCell sx={headCellSx}>REPORTS TO</TableCell>
                        <TableCell sx={headCellSx}>STATUS</TableCell>
                    </TableRow>
                </TableHead>
                <TableBody>
                    {rows.map((r) => {
                        const raw = valuesOf(r.rowNumber);
                        const problem = r.outcome === 'error' || r.outcome === 'failed';
                        return (
                            <TableRow key={r.rowNumber} sx={{ backgroundColor: problem ? 'var(--mui-palette-error-soft)' : 'transparent', verticalAlign: 'top' }}>
                                <TableCell sx={{ ...cellSx, color: 'var(--mui-palette-text-secondary)' }}>{r.rowNumber}</TableCell>
                                <TableCell sx={{ ...cellSx, fontWeight: 600, color: 'var(--crm-slate-900)', minWidth: 120 }}>
                                    {r.fullName || joinName(raw) || '-'}
                                    {r.isGroupUser && <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)' }}>Group login</Typography>}
                                </TableCell>
                                <TableCell sx={{ ...cellSx, minWidth: 150 }}>{r.email || raw.email || '-'}</TableCell>
                                <TableCell sx={cellSx}>{r.username || raw.username || '-'}</TableCell>
                                <TableCell sx={cellSx}>
                                    {r.role || raw.role || '-'}
                                    {(r.department || raw.department) && (
                                        <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>{r.department || raw.department}</Typography>
                                    )}
                                </TableCell>
                                <TableCell sx={cellSx}>
                                    {r.reportsTo ? r.reportsTo.name : raw.reportsTo || '-'}
                                    {r.reportsTo && r.reportsTo.id === null && !r.errors.some((e) => e.field === 'reportsTo') && (
                                        <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)' }}>Added from this file</Typography>
                                    )}
                                </TableCell>
                                <TableCell sx={{ ...cellSx, minWidth: 170 }}>
                                    <StatusPill kind={problem ? 'problem' : 'ready'} />
                                    {problem && <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-error-main)', mt: 0.5, overflowWrap: 'anywhere' }}>{problemText(r)}</Typography>}
                                </TableCell>
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
        </TableContainer>
    );
}

/** A results list: row, name, email and why. */
function ReasonRows({ rows }: { rows: { rowNumber: number; name: string; email: string; reason: string }[] }) {
    return (
        <TableContainer sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px', maxHeight: 260, overflowX: 'auto' }}>
            <Table size="small" stickyHeader sx={{ minWidth: 520 }}>
                <TableHead>
                    <TableRow>
                        <TableCell sx={headCellSx}>ROW</TableCell>
                        <TableCell sx={headCellSx}>NAME</TableCell>
                        <TableCell sx={headCellSx}>EMAIL</TableCell>
                        <TableCell sx={headCellSx}>WHY</TableCell>
                    </TableRow>
                </TableHead>
                <TableBody>
                    {rows.map((r) => (
                        <TableRow key={r.rowNumber} sx={{ verticalAlign: 'top' }}>
                            <TableCell sx={{ ...cellSx, color: 'var(--mui-palette-text-secondary)' }}>{r.rowNumber}</TableCell>
                            <TableCell sx={{ ...cellSx, fontWeight: 600, color: 'var(--crm-slate-900)', minWidth: 110 }}>{r.name || '-'}</TableCell>
                            <TableCell sx={{ ...cellSx, minWidth: 140 }}>{r.email || '-'}</TableCell>
                            <TableCell sx={{ ...cellSx, minWidth: 180 }}>{r.reason}</TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </TableContainer>
    );
}

/** What a bulk add did, for the page's toast once the dialog closes. */
export interface UserImportSummary {
    created: number;
    invitesNotSent: number;
}

export interface UserImportDialogProps {
    open: boolean;
    /** `summary` is null when nobody was added. */
    onClose: (summary: UserImportSummary | null) => void;
}

/** Mounts a fresh wizard each time it opens. */
export function UserImportDialog(props: UserImportDialogProps) {
    return props.open ? <UserImportWizard {...props} /> : null;
}

/** One add of the checked rows, sent in batches; `sent` rows of `queue` have answered. */
interface AddRun {
    importId: string;
    queue: UserImportRow[];
    sent: number;
    results: UserImportRowResult[];
    /** Rows the check found problems in (not sent). */
    skipped: UserImportRowResult[];
    options: { defaultRole?: string; allowOtherDomain?: boolean };
    /** A request that failed (network, server, rate limit): the add stopped there and can go on with the rest. */
    failure: string | null;
    /** Rows of the batch whose answer was lost (timeout, dropped connection): they may be added already. */
    uncertain: number[];
    /** Stopped by the admin before every batch was sent. */
    stopped: boolean;
}

/**
 * Bulk add users from a .csv / .xlsx: upload (with a template), map the columns, a check on the server that shows
 * each row's username, role and manager or its problems before anything is saved, then the ready rows are added a few
 * at a time (each is emailed an invite) with progress, and a results step lists the rows not added (downloadable to
 * fix and upload again) and the invites that weren't sent.
 */
function UserImportWizard({ open, onClose }: UserImportDialogProps) {
    const theme = useTheme();
    const isPhone = useMediaQuery(theme.breakpoints.down('sm'));
    const { user: me } = useAuth();
    const meta = useAdminUsersMeta();
    const importUsers = useImportAdminUsers();

    const [step, setStep] = useState(0);
    const [parsed, setParsed] = useState<ParsedFile | null>(null);
    const [mapping, setMapping] = useState<ColumnMapping>({});
    const [parsing, setParsing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [filter, setFilter] = useState<'all' | 'ready' | 'error'>('all');
    const [defaultRole, setDefaultRole] = useState('');
    const [allowOtherDomain, setAllowOtherDomain] = useState(false);
    const [run, setRun] = useState<AddRun | null>(null);
    const [running, setRunning] = useState(false);
    /** Stop asked for: the add ends after the batch in flight. */
    const [stopping, setStopping] = useState(false);
    const [downloading, setDownloading] = useState(false);
    const stopRef = useRef(false);
    const mountedRef = useRef(true);
    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    const { rows, tooLong } = useMemo(() => (parsed ? rowsFrom(parsed, mapping) : { rows: [], tooLong: [] }), [parsed, mapping]);
    const valuesByRow = useMemo(() => {
        const map = new Map<number, UserImportRowValues>();
        rows.forEach((r) => map.set(r.rowNumber, r.values));
        return map;
    }, [rows]);
    const valuesOf = (rowNumber: number) => valuesByRow.get(rowNumber) ?? {};
    const missingRequired = USER_IMPORT_CONFIG.fields.filter((f) => f.required && !mapping[f.key]);

    // Roles this admin may give (the user form's rule): a Super Admin only by a Super Admin, and only roles whose admin
    // areas the admin holds (the API's SUPER_ADMIN_ONLY / ADMIN_AREA_NOT_HELD).
    const actorGrant = useMemo(() => adminGrantOf(me), [me]);
    const mayGrantSuperAdmin = isSuperAdminRole(me?.role);
    const roleOptions = useMemo(
        () => (meta.data?.roles ?? []).filter((r) => (mayGrantSuperAdmin || !isSuperAdminRole(r.name)) && mayManageRoleAreas(actorGrant, r)).map((r) => r.name),
        [meta.data?.roles, mayGrantSuperAdmin, actorGrant],
    );
    const companyDomains = useMemo(() => meta.data?.companyDomains ?? [], [meta.data?.companyDomains]);
    const withoutRole = rows.filter((r) => !r.values.role).length;
    const roleMissing = withoutRole > 0 && !defaultRole;
    // As in the user form: the "another domain" checkbox shows whenever an email needs it (every email when no company
    // domains are set), or while it is ticked.
    const outsideDomain = useMemo(() => rows.filter((r) => needsOtherDomain(r.values.email ?? '', companyDomains)).length, [rows, companyDomains]);
    const showOtherDomain = Boolean(meta.data) && (outsideDomain > 0 || allowOtherDomain);
    const options = { defaultRole: defaultRole || undefined, allowOtherDomain: showOtherDomain && allowOtherDomain ? true : undefined };

    // The server's check of the mapped rows with the options (nothing is saved).
    const check = useQuery({
        queryKey: ['admin-users-import-check', parsed?.fileName, rows, options.defaultRole ?? '', options.allowOtherDomain ?? false],
        queryFn: () => userAdminService.importUsers({ rows, ...options, fileName: parsed?.fileName, dryRun: true }),
        enabled: step === 2 && rows.length > 0,
        staleTime: 0,
        gcTime: 0,
        retry: false,
        placeholderData: keepPreviousData,
    });
    const checked = useMemo(() => [...(check.data?.rows ?? []), ...tooLong].sort(byRow), [check.data, tooLong]);
    const readyCount = check.data?.ready ?? 0;
    const problemCount = checked.length - readyCount;
    const checkSettled = rows.length === 0 || (Boolean(check.data) && !check.isFetching && !check.isPlaceholderData);
    const shownChecked = filter === 'all' ? checked : checked.filter((r) => (filter === 'ready' ? r.outcome === 'ready' : r.outcome !== 'ready'));

    const handleFile = async (file: File) => {
        setError(null);
        setParsing(true);
        try {
            const next = await parseFile(file);
            if (next.rows.length > MAX_USER_IMPORT_ROWS) {
                setError(`This file has ${next.rows.length} rows. Add at most ${MAX_USER_IMPORT_ROWS} users at a time: split the file and upload each part.`);
                return;
            }
            setParsed(next);
            setMapping(autoMapColumns(USER_IMPORT_CONFIG, next.headers));
            setStep(1);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not read this file.');
        } finally {
            setParsing(false);
        }
    };

    /** Sends the rows of `base.queue` from `base.sent` on, a batch at a time, until done, stopped or a request fails. */
    const sendBatches = async (base: AddRun) => {
        stopRef.current = false;
        setStopping(false);
        setRunning(true);
        setRun({ ...base, failure: null, stopped: false });
        let { sent, results } = base;
        let failure: string | null = null;
        let uncertain: number[] = [];
        let stopped = false;
        while (sent < base.queue.length) {
            if (stopRef.current || !mountedRef.current) {
                stopped = true;
                break;
            }
            const batch = base.queue.slice(sent, sent + USER_IMPORT_CHUNK_SIZE);
            try {
                const done = await importUsers.mutateAsync({ rows: batch, ...base.options, fileName: parsed?.fileName, importId: base.importId, dryRun: false });
                sent += batch.length;
                results = [...results, ...done.rows];
                const progress = { sent, results };
                setRun((r) => (r ? { ...r, ...progress } : r));
            } catch (err) {
                failure = errorMessage(err, 'The connection to the server failed.');
                // "Try the rest" sends this batch again with the same import id: the server answers rows it already
                // added as added (never twice), so only a finish without trying again leaves them unknown.
                if (answerLost(err)) uncertain = batch.map((r) => r.rowNumber);
                break;
            }
        }
        if (!mountedRef.current) return;
        setRunning(false);
        setRun((r) => (r ? { ...r, failure, stopped, uncertain } : r));
        if (!failure) setStep(4);
    };

    const startAdd = () => {
        const ready = new Set(checked.filter((r) => r.outcome === 'ready').map((r) => r.rowNumber));
        void sendBatches({
            importId: newImportId(),
            queue: rows.filter((r) => ready.has(r.rowNumber)),
            sent: 0,
            results: [],
            skipped: checked.filter((r) => r.outcome !== 'ready'),
            options,
            failure: null,
            uncertain: [],
            stopped: false,
        });
        setStep(3);
    };

    // Results.
    const created = run ? run.results.filter((r) => r.outcome === 'created') : [];
    const invitesNotSent = created.filter((r) => r.invite && r.invite.status !== 'sent');
    const notAdded = useMemo(() => {
        if (!run) return [];
        const unsentReason = run.failure ? `Not sent: ${run.failure}` : 'Not added: the add was stopped before this row.';
        const toRow = (r: UserImportRowResult, reason: string) => {
            const raw = valuesByRow.get(r.rowNumber) ?? {};
            return { rowNumber: r.rowNumber, name: r.fullName || joinName(raw), email: r.email || raw.email || '', reason };
        };
        return [
            ...run.skipped.map((r) => toRow(r, problemText(r))),
            ...run.results.filter((r) => r.outcome !== 'created').map((r) => toRow(r, problemText(r) || 'Not added.')),
            ...run.queue
                .slice(run.sent)
                .map((q) => ({ rowNumber: q.rowNumber, name: joinName(q.values), email: q.values.email ?? '', reason: run.uncertain.includes(q.rowNumber) ? UNCERTAIN_REASON : unsentReason })),
        ].sort(byRow);
    }, [run, valuesByRow]);

    const summary = (): UserImportSummary | null => (created.length > 0 ? { created: created.length, invitesNotSent: invitesNotSent.length } : null);
    const close = () => onClose(summary());

    const download = async () => {
        if (!parsed) return;
        setDownloading(true);
        try {
            await downloadNotAdded(
                parsed,
                notAdded.map((r) => ({ rowNumber: r.rowNumber, reason: r.reason })),
            );
        } catch (err) {
            setError(errorMessage(err, 'Could not make the file.'));
        } finally {
            setDownloading(false);
        }
    };

    const templateConfig = useMemo<ImportEntityConfig>(() => {
        // The template's sample Role is a role this admin may give.
        const role = roleOptions.find((r) => !isSuperAdminRole(r)) ?? '';
        return { ...USER_IMPORT_CONFIG, fields: USER_IMPORT_CONFIG.fields.map((f) => (f.key === 'role' ? { ...f, sample: [role, role] } : f)) };
    }, [roleOptions]);

    const total = run?.queue.length ?? 0;
    const sent = run?.sent ?? 0;

    return (
        <Dialog open={open} onClose={running ? undefined : close} fullWidth maxWidth="md" aria-labelledby="user-import-title" slotProps={{ paper: { sx: phoneDialogPaperSx } }}>
            <DialogTitle id="user-import-title" sx={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--crm-slate-900)', pb: 1 }}>
                Bulk add users
            </DialogTitle>
            <DialogContent sx={{ pt: 1 }}>
                <Stepper activeStep={step} alternativeLabel={isPhone} sx={{ mb: 3, mt: 1, '& .MuiStepLabel-label': { fontSize: { xs: '0.66rem', sm: '0.8rem' } } }}>
                    {STEPS.map((label) => (
                        <Step key={label}>
                            <StepLabel>{label}</StepLabel>
                        </Step>
                    ))}
                </Stepper>

                {step === 0 && (
                    <Box>
                        <FileUploadDropzone loading={parsing} error={error} entityPlural="Users" onFileSelected={handleFile} onDownloadTemplate={() => downloadSampleTemplate(templateConfig)} />
                        <Typography sx={{ ...noteSx, mt: 1.5 }}>
                            One person per row, up to {MAX_USER_IMPORT_ROWS}. First Name and Email are needed; a blank Username is made from the name. Reports To takes the
                            username, email or full name of a current user, or of a person in a row above. Everyone added is emailed an invite to set their password.
                        </Typography>
                    </Box>
                )}

                {step === 1 && parsed && <ColumnMappingStep config={USER_IMPORT_CONFIG} parsed={parsed} mapping={mapping} onChange={setMapping} />}

                {step === 2 && (
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: { xs: 1, sm: 2 }, alignItems: 'flex-start' }}>
                            <TextField
                                select
                                size="small"
                                label="Role for rows without one"
                                value={defaultRole}
                                onChange={(e) => setDefaultRole(e.target.value)}
                                error={roleMissing}
                                helperText={
                                    withoutRole > 0
                                        ? roleMissing
                                            ? `Pick one: ${plural(withoutRole, 'row has', 'rows have')} no role.`
                                            : `For the ${plural(withoutRole, 'row')} with no role.`
                                        : 'Every row names its role.'
                                }
                                sx={{ ...inputSx, flex: { xs: '1 1 100%', sm: '0 1 300px' }, minWidth: 0 }}
                            >
                                <MenuItem value="">
                                    <em>None</em>
                                </MenuItem>
                                {roleOptions.map((name) => (
                                    <MenuItem key={name} value={name}>
                                        {name}
                                    </MenuItem>
                                ))}
                            </TextField>
                            {showOtherDomain && (
                                <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                                    <FormControlLabel
                                        control={<Checkbox size="small" checked={allowOtherDomain} onChange={(e) => setAllowOtherDomain(e.target.checked)} />}
                                        label={<Typography sx={{ fontSize: '0.82rem', color: 'var(--crm-slate-700)' }}>Allow emails outside the company domains</Typography>}
                                        sx={{ mr: 0, minHeight: 40 }}
                                    />
                                    <Typography sx={{ ...noteSx, fontSize: '0.72rem', overflowWrap: 'anywhere' }}>
                                        {outsideDomain > 0 ? `${plural(outsideDomain, 'row uses', 'rows use')} another domain. ` : ''}
                                        Company domains: {companyDomains.join(', ') || 'none set (Admin › Integrations)'}.
                                    </Typography>
                                </Box>
                            )}
                        </Box>

                        {rows.length > 0 && check.isLoading && (
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 3, justifyContent: 'center' }}>
                                <CircularProgress size={18} />
                                <Typography sx={{ fontSize: '0.85rem', color: 'var(--mui-palette-text-secondary)' }}>Checking {plural(rows.length, 'row')}…</Typography>
                            </Box>
                        )}
                        {check.isError && (
                            <Alert severity="error" sx={{ fontSize: '0.8rem', overflowWrap: 'anywhere' }}>
                                {errorMessage(check.error, 'Could not check the file.')}
                            </Alert>
                        )}
                        {(check.data || rows.length === 0) && (
                            <>
                                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
                                    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                                        <StatusPill kind="ready" count={readyCount} />
                                        <StatusPill kind="problem" count={problemCount} />
                                        {check.isFetching && <CircularProgress size={14} aria-label="Checking again" />}
                                    </Box>
                                    <ToggleButtonGroup
                                        size="small"
                                        exclusive
                                        value={filter}
                                        onChange={(_, v) => v && setFilter(v)}
                                        sx={{
                                            flexWrap: 'wrap',
                                            '& .MuiToggleButton-root': { textTransform: 'none', fontSize: '0.75rem', py: 0.4, px: 1.25, minHeight: 32 },
                                            '& .Mui-selected': { color: 'var(--crm-text-blue-900) !important', backgroundColor: 'var(--mui-palette-primary-soft) !important' },
                                        }}
                                    >
                                        <ToggleButton value="all">All</ToggleButton>
                                        <ToggleButton value="ready">Ready</ToggleButton>
                                        <ToggleButton value="error">Problems</ToggleButton>
                                    </ToggleButtonGroup>
                                </Box>
                                <CheckedRows rows={shownChecked} valuesOf={valuesOf} />
                                <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-muted)' }}>
                                    Nothing is saved yet. Only ready rows are added
                                    {problemCount > 0 ? `; the ${plural(problemCount, 'row')} with problems ${problemCount === 1 ? 'is' : 'are'} skipped (fix them in the file and upload it again)` : ''}.
                                    Each person added is emailed an invite to set their password.
                                </Typography>
                            </>
                        )}
                    </Box>
                )}

                {step === 3 && run && (
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, py: 1 }}>
                        <Typography sx={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--crm-slate-900)' }} aria-live="polite">
                            {running ? `Adding users: ${sent} of ${total} done` : `${sent} of ${total} done`}
                        </Typography>
                        <LinearProgress variant="determinate" value={total > 0 ? (sent / total) * 100 : 0} sx={{ height: 8, borderRadius: 4 }} aria-label="Users added so far" />
                        <Typography sx={noteSx}>
                            {plural(created.length, 'user')} added
                            {invitesNotSent.length > 0 ? ` (${plural(invitesNotSent.length, 'invite')} not sent)` : ''}
                            {run.results.length - created.length > 0 ? `, ${plural(run.results.length - created.length, 'row')} not added` : ''}. Each person is emailed an invite as
                            they are added, so this takes a few seconds per batch of {USER_IMPORT_CHUNK_SIZE}.
                        </Typography>
                        {running && stopping && <Typography sx={noteSx}>Stopping after this batch…</Typography>}
                        {run.failure && (
                            <Alert severity="error" sx={{ fontSize: '0.8rem', overflowWrap: 'anywhere' }}>
                                The add stopped: {run.failure} {plural(total - sent, 'row')} {total - sent === 1 ? 'was' : 'were'} not sent. Try the rest now, or finish to see what was done.
                                {run.uncertain.length > 0 &&
                                    ` The server didn’t answer for the last batch, so some of its ${plural(run.uncertain.length, 'person', 'people')} may already be added. Trying again is safe: anyone already added comes back as added, never twice.`}
                            </Alert>
                        )}
                    </Box>
                )}

                {step === 4 && run && (
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <Alert severity={created.length > 0 ? (invitesNotSent.length > 0 || notAdded.length > 0 ? 'warning' : 'success') : 'info'} sx={{ fontSize: '0.8rem' }}>
                            Added {plural(created.length, 'user')}
                            {invitesNotSent.length > 0 ? `; ${plural(invitesNotSent.length, 'invite')} not sent` : ''}
                            {notAdded.length > 0 ? `; ${plural(notAdded.length, 'row')} not added` : ''}.{run.stopped ? ' You stopped the add before every row was sent.' : ''}
                        </Alert>
                        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                            <StatusPill kind="added" count={created.length} />
                            <StatusPill kind="inviteNotSent" count={invitesNotSent.length} />
                            <StatusPill kind="notAdded" count={notAdded.length} />
                        </Box>

                        {notAdded.length > 0 && (
                            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
                                    <Typography sx={sectionTitleSx}>Not added</Typography>
                                    <Button
                                        variant="outlined"
                                        size="small"
                                        startIcon={downloading ? <CircularProgress size={14} color="inherit" /> : <FileDownloadOutlinedIcon />}
                                        disabled={downloading}
                                        onClick={() => void download()}
                                        sx={{ ...secondaryButtonSx, minHeight: 36 }}
                                    >
                                        Download rows not added
                                    </Button>
                                </Box>
                                <ReasonRows rows={notAdded} />
                                <Typography sx={noteSx}>The download keeps your columns and adds an {IMPORT_ERRORS_HEADER} column: fix the rows and upload the file again.</Typography>
                                {error && (
                                    <Alert severity="error" sx={{ fontSize: '0.8rem' }}>
                                        {error}
                                    </Alert>
                                )}
                            </Box>
                        )}

                        {invitesNotSent.length > 0 && (
                            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                <Typography sx={sectionTitleSx}>Added, invite not sent</Typography>
                                <ReasonRows
                                    rows={invitesNotSent.map((r) => ({ rowNumber: r.rowNumber, name: r.fullName || r.username || '', email: r.email || '', reason: inviteProblem(r) }))}
                                />
                                <Typography sx={noteSx}>
                                    They are added and show as Invited, but can’t sign in until they set a password. Resend it from the user’s menu (Resend invite) once email works.
                                </Typography>
                            </Box>
                        )}
                    </Box>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 2, borderTop: '1px solid var(--mui-palette-border-main)', flexWrap: 'wrap', gap: 1 }}>
                {step === 3 && running ? (
                    <Button
                        onClick={() => {
                            stopRef.current = true;
                            setStopping(true);
                        }}
                        disabled={stopping}
                        sx={textBtnSx}
                    >
                        Stop after this batch
                    </Button>
                ) : (
                    step !== 4 && (
                        <Button onClick={close} sx={textBtnSx}>
                            {step === 3 ? 'Close' : 'Cancel'}
                        </Button>
                    )
                )}
                <Box sx={{ flex: 1 }} />
                {(step === 1 || step === 2) && (
                    <Button onClick={() => setStep(step - 1)} sx={textBtnSx}>
                        Back
                    </Button>
                )}
                {step === 1 && (
                    <Button variant="contained" disabled={missingRequired.length > 0} onClick={() => setStep(2)} sx={actionBtnSx}>
                        {missingRequired.length > 0 ? `Map ${missingRequired[0].label} to continue` : 'Check rows'}
                    </Button>
                )}
                {step === 2 && (
                    <Button variant="contained" disabled={!checkSettled || readyCount === 0 || roleMissing} onClick={startAdd} sx={actionBtnSx}>
                        {`Add ${plural(readyCount, 'user')}`}
                    </Button>
                )}
                {step === 3 && !running && run?.failure && (
                    <>
                        <Button onClick={() => setStep(4)} sx={textBtnSx}>
                            Finish
                        </Button>
                        <Button variant="contained" onClick={() => void sendBatches(run)} sx={actionBtnSx}>
                            Try the rest
                        </Button>
                    </>
                )}
                {step === 4 && (
                    <Button variant="contained" onClick={close} sx={actionBtnSx}>
                        Done
                    </Button>
                )}
            </DialogActions>
        </Dialog>
    );
}
