'use client';

import React, { useRef, useState } from 'react';
import { Button, CircularProgress, IconButton, ListItemText, Menu, MenuItem, Tooltip } from '@mui/material';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import FileUploadOutlinedIcon from '@mui/icons-material/FileUploadOutlined';
import { secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useImportPdfTemplate } from '@/hooks/queries/usePdfTemplates';
import { pdfTemplateService } from '@/services/pdfTemplate.service';
import type { PdfTemplateExportWhich, PdfTemplateImportResult, PdfTemplateListItem } from '@/types/pdfTemplate.types';
import { saveBlob } from '@/utils/csvExport';

/**
 * Template files (CRM-429): Export saves a template, with the images it uses, as one .json file another CRM can import;
 * Import makes a new, inactive template from such a file.
 */

/** Matches the API's body limit for an import. */
const IMPORT_MAX_BYTES = 30 * 1024 * 1024;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The toast after an import: what was made and what happened to its images. */
export function importedMessage(result: PdfTemplateImportResult): { message: string; severity: 'success' | 'warning' } {
    const { template, imagesAdded, imagesReused, imagesMissing } = result;
    const images = [imagesAdded ? `${plural(imagesAdded, 'image')} added` : '', imagesReused ? `${plural(imagesReused, 'image')} already here` : ''].filter(Boolean).join(', ');
    const base = `Imported "${template.name}" as an inactive template${images ? ` (${images})` : ''}. Check it, then activate it.`;
    if (!imagesMissing.length) return { message: base, severity: 'success' };
    return { message: `${base} ${plural(imagesMissing.length, 'image')} the file didn't carry will print blank: pick ${imagesMissing.length === 1 ? 'it' : 'them'} again in the builder.`, severity: 'warning' };
}

interface ExportProps {
    template: PdfTemplateListItem;
    disabled?: boolean;
    sx: object;
    onError: (err: unknown) => void;
}

/** Row action: downloads the template file. With unpublished changes, asks which design to export. */
export function ExportTemplateButton({ template, disabled, sx, onError }: ExportProps) {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const [busy, setBusy] = useState(false);

    const download = async (which: PdfTemplateExportWhich) => {
        setAnchor(null);
        setBusy(true);
        try {
            const { fileName, file } = await pdfTemplateService.exportFile(template.id, which);
            saveBlob(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }), fileName);
        } catch (err) {
            onError(err);
        } finally {
            setBusy(false);
        }
    };

    return (
        <>
            <Tooltip title="Export file">
                <span>
                    <IconButton
                        size="small"
                        aria-label={`Export ${template.name} as a file`}
                        aria-haspopup={template.hasDraft ? 'menu' : undefined}
                        disabled={disabled || busy}
                        onClick={(e) => {
                            e.stopPropagation();
                            if (template.hasDraft) setAnchor(e.currentTarget);
                            else void download('published');
                        }}
                        sx={sx}
                    >
                        {busy ? <CircularProgress size={14} /> : <FileDownloadOutlinedIcon sx={{ fontSize: 17 }} />}
                    </IconButton>
                </span>
            </Tooltip>
            <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)} onClick={(e) => e.stopPropagation()}>
                <MenuItem onClick={() => void download('published')}>
                    <ListItemText primary={`Published version (v${template.publishedVersionNo})`} secondary="What prints now" />
                </MenuItem>
                <MenuItem onClick={() => void download('draft')}>
                    <ListItemText primary="Unpublished changes" secondary="The saved draft" />
                </MenuItem>
            </Menu>
        </>
    );
}

interface ImportProps {
    onImported: (result: PdfTemplateImportResult) => void;
    onError: (err: unknown) => void;
}

/** Header button: picks a template file and imports it. */
export function ImportTemplateButton({ onImported, onError }: ImportProps) {
    const fileRef = useRef<HTMLInputElement>(null);
    const importFile = useImportPdfTemplate();

    const run = async (picked: File) => {
        if (picked.size > IMPORT_MAX_BYTES) return onError(new Error('The file is larger than 30 MB.'));
        let parsed: unknown;
        try {
            parsed = JSON.parse(await picked.text());
        } catch {
            return onError(new Error('This is not a PDF template file.'));
        }
        try {
            onImported(await importFile.mutateAsync(parsed));
        } catch (err) {
            onError(err);
        }
    };

    return (
        <>
            <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                hidden
                aria-label="Template file to import"
                onChange={(e) => {
                    const picked = e.target.files?.[0];
                    e.target.value = '';
                    if (picked) void run(picked);
                }}
            />
            <Button
                variant="outlined"
                disabled={importFile.isPending}
                startIcon={importFile.isPending ? <CircularProgress size={14} /> : <FileUploadOutlinedIcon />}
                onClick={() => fileRef.current?.click()}
                sx={{ ...secondaryButtonSx, height: 36 }}
            >
                Import
            </Button>
        </>
    );
}
