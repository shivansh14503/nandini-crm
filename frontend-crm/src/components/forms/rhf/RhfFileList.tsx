'use client';

import React, { useRef, useState } from 'react';
import { Box, CircularProgress, IconButton, Tooltip, Typography } from '@mui/material';
import CloudUploadOutlinedIcon from '@mui/icons-material/CloudUploadOutlined';
import InsertDriveFileOutlinedIcon from '@mui/icons-material/InsertDriveFileOutlined';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { useController, useFormContext, type FieldPath, type FieldValues } from 'react-hook-form';
import { FormField } from '../FormField';
import type { FieldSize } from '../fieldSizing';
import { recordFileService } from '@/services/recordFile.service';
import { RECORD_FILE_RULES, formatFileSize, isRecordFile, recordFileAccept, type RecordFile, type RecordFileModule } from '@/types/recordFile.types';
import { FileLink } from './RhfFileUpload';

export interface RhfFileListProps<T extends FieldValues> {
    name: FieldPath<T>;
    label: string;
    /** Module the files are uploaded for (decides the types and size allowed). */
    module: RecordFileModule;
    required?: boolean;
    hint?: React.ReactNode;
    disabled?: boolean;
    /** Most files the field holds. */
    maxFiles?: number;
    /** Width token (default `lg`). */
    fieldSize?: FieldSize;
}

const removeButtonSx = {
    width: 32,
    height: 32,
    flexShrink: 0,
    border: '1px solid var(--mui-palette-border-main)',
    color: 'var(--mui-palette-text-secondary)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    borderRadius: '8px',
    transition: 'all 0.15s ease',
    '&:hover': {
        color: 'var(--mui-palette-error-main)',
        backgroundColor: 'var(--mui-palette-error-soft)',
        borderColor: 'var(--mui-palette-error-softBorder)',
    },
} as const;

const rowSx = {
    minHeight: 40,
    display: 'flex',
    alignItems: 'center',
    gap: 1,
    px: 1.25,
    py: 0.5,
    borderRadius: '8px',
    border: '1px solid var(--mui-palette-border-strong)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    minWidth: 0,
} as const;

/** The files as links, one per line (view mode and the drawer). */
export function FileLinkList({ files }: { files: readonly RecordFile[] }) {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25, minWidth: 0 }}>
            {files.map((file) => (
                <Box key={file.id} sx={{ display: 'flex', alignItems: 'baseline', gap: 0.75, minWidth: 0 }}>
                    <FileLink file={file} />
                    <Typography component="span" sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-muted)', flexShrink: 0 }}>
                        {formatFileSize(file.sizeBytes)}
                    </Typography>
                </Box>
            ))}
        </Box>
    );
}

/**
 * A field of several files: pick or drop one or more (the module's types and size, RECORD_FILE_RULES). Each uploads
 * at once and joins the list (`RecordFile[]`), which the record links when it saves. Files open from their link and
 * can be removed one by one; view mode lists the links.
 */
export function RhfFileList<T extends FieldValues>({ name, label, module, required, hint, disabled, maxFiles = 20, fieldSize = 'lg' }: RhfFileListProps<T>) {
    const { field, fieldState } = useController<T>({ name });
    const inputRef = useRef<HTMLInputElement>(null);
    const [uploading, setUploading] = useState(0);
    const [uploadError, setUploadError] = useState<string | null>(null);
    const [dragging, setDragging] = useState(false);
    const files: RecordFile[] = Array.isArray(field.value) ? (field.value as unknown[]).filter(isRecordFile) : [];
    const { getValues } = useFormContext<T>();
    // The list as the form holds it now, so uploads finishing one after another each add to what the one before left.
    const currentFiles = (): RecordFile[] => {
        const value: unknown = getValues(name);
        return Array.isArray(value) ? value.filter(isRecordFile) : [];
    };
    const error = uploadError ?? fieldState.error?.message;
    const full = files.length >= maxFiles;

    const pick = () => {
        if (!disabled && !full) inputRef.current?.click();
    };

    const upload = async (picked: FileList | null | undefined) => {
        if (!picked?.length || disabled) return;
        const room = maxFiles - currentFiles().length;
        const chosen = Array.from(picked).slice(0, Math.max(0, room));
        setUploadError(picked.length > chosen.length ? `${label} can hold at most ${maxFiles} files.` : null);
        setUploading((n) => n + chosen.length);
        for (const file of chosen) {
            try {
                const uploaded = await recordFileService.upload(file, module);
                field.onChange([...currentFiles(), uploaded]);
            } catch (err) {
                setUploadError(`${file.name}: ${err instanceof Error ? err.message : 'The file could not be uploaded.'}`);
            } finally {
                setUploading((n) => n - 1);
            }
        }
        field.onBlur();
    };

    const remove = (id: string) => {
        setUploadError(null);
        field.onChange(files.filter((f) => f.id !== id));
        field.onBlur();
    };

    return (
        <FormField name={name} label={label} required={required} hint={hint} size={fieldSize} fit={null} viewValue={files.length ? <FileLinkList files={files} /> : ''}>
            <input
                ref={inputRef}
                type="file"
                hidden
                multiple
                accept={recordFileAccept(module)}
                onChange={(e) => {
                    void upload(e.target.files);
                    e.target.value = '';
                }}
            />
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, minWidth: 0 }}>
                {files.map((file) => (
                    <Box key={file.id} sx={rowSx}>
                        <InsertDriveFileOutlinedIcon sx={{ fontSize: 20, color: 'var(--crm-text-blue-600)', flexShrink: 0 }} />
                        <Box sx={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
                            <FileLink file={file} />
                            <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-muted)' }}>{formatFileSize(file.sizeBytes)}</Typography>
                        </Box>
                        {!disabled && (
                            <Tooltip title="Remove file">
                                <IconButton size="small" aria-label={`Remove ${file.fileName}`} onClick={() => remove(file.id)} sx={removeButtonSx}>
                                    <CloseRoundedIcon sx={{ fontSize: 18 }} />
                                </IconButton>
                            </Tooltip>
                        )}
                    </Box>
                ))}
                {!disabled && !full && (
                    <Box
                        role="button"
                        tabIndex={0}
                        aria-label={`${label}: add files`}
                        onClick={pick}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                pick();
                            }
                        }}
                        onDragOver={(e) => {
                            e.preventDefault();
                            setDragging(true);
                        }}
                        onDragLeave={() => setDragging(false)}
                        onDrop={(e) => {
                            e.preventDefault();
                            setDragging(false);
                            void upload(e.dataTransfer.files);
                        }}
                        sx={{
                            ...rowSx,
                            border: `1px dashed ${error ? 'var(--mui-palette-error-main)' : dragging ? 'var(--crm-blue-300)' : 'var(--mui-palette-border-strong)'}`,
                            backgroundColor: dragging ? 'var(--mui-palette-primary-soft)' : 'var(--mui-palette-background-paper)',
                            cursor: 'pointer',
                            outline: 'none',
                            transition: 'all 0.15s ease',
                            '&:hover, &:focus-visible': {
                                borderColor: 'var(--crm-blue-300)',
                                backgroundColor: 'var(--mui-palette-primary-soft)',
                                '& .file-upload-title': { color: 'var(--crm-text-blue-700)' },
                            },
                            '&:focus-visible': { boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.22)' },
                        }}
                    >
                        {uploading > 0 ? (
                            <CircularProgress size={18} sx={{ color: 'var(--mui-palette-primary-main)', flexShrink: 0 }} />
                        ) : (
                            <CloudUploadOutlinedIcon sx={{ fontSize: 20, color: 'var(--mui-palette-text-muted)', flexShrink: 0 }} />
                        )}
                        <Box sx={{ minWidth: 0 }}>
                            <Typography className="file-upload-title" sx={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--crm-slate-700)', lineHeight: 1.3 }}>
                                {uploading > 0 ? `Uploading ${uploading} file${uploading === 1 ? '' : 's'}…` : files.length ? 'Add more files' : 'Choose files or drop them here'}
                            </Typography>
                            <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-muted)', lineHeight: 1.3 }}>{RECORD_FILE_RULES[module].summary}</Typography>
                        </Box>
                    </Box>
                )}
                {disabled && files.length === 0 && (
                    <Typography sx={{ fontSize: '0.85rem', color: 'var(--mui-palette-text-muted)' }}>No files</Typography>
                )}
            </Box>
            {error && (
                <Typography role="alert" sx={{ mt: 0.5, mx: '14px', fontSize: '0.75rem', color: 'var(--mui-palette-error-main)' }}>
                    {error}
                </Typography>
            )}
        </FormField>
    );
}
