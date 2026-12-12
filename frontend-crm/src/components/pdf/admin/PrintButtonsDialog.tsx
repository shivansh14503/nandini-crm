'use client';

import React, { useMemo, useState } from 'react';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Skeleton, TextField, Typography, useMediaQuery, useTheme } from '@mui/material';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import { useQueryClient } from '@tanstack/react-query';
import { ErrorAlert } from '@/components/common/ErrorAlert';
import { errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useAdminSetting } from '@/hooks/queries/useAdminSetting';
import { queryKeys } from '@/hooks/queries/queryKeys';
import {
    PDF_MODULE_LABELS,
    PDF_MODULES,
    PRINT_BUTTON_LABEL_MAX,
    PRINT_BUTTON_TOOLTIP_MAX,
    PRINT_BUTTONS_SETTING_KEY,
    type PdfModule,
    type PdfTemplateListItem,
    type PrintButtonSettings,
} from '@/types/pdfTemplate.types';
import { StatusChip } from './PdfTemplateChips';

/**
 * Admin › PDF Templates › Print buttons (CRM-451): the text and tooltip of each module's Print / PDF button. A module
 * shows the button only while it has an active template, which each row says.
 */
export function PrintButtonsDialog({
    open,
    templates,
    onClose,
    onSaved,
}: {
    open: boolean;
    /** Every template (inactive ones too), to say which modules show the button. */
    templates: PdfTemplateListItem[];
    onClose: () => void;
    onSaved: (message: string) => void;
}) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const queryClient = useQueryClient();
    const { query, save, reset } = useAdminSetting<PrintButtonSettings>(PRINT_BUTTONS_SETTING_KEY);
    // Edits made since the dialog opened (null = none yet: the saved text shows). Closing drops them.
    const [edits, setEdits] = useState<PrintButtonSettings | null>(null);
    const [error, setError] = useState<string | null>(null);
    const draft = edits ?? query.data?.value ?? null;

    const close = () => {
        setEdits(null);
        setError(null);
        onClose();
    };

    const activeCount = useMemo(() => {
        const counts = new Map<PdfModule, number>();
        for (const t of templates) if (t.isActive) counts.set(t.module, (counts.get(t.module) ?? 0) + 1);
        return counts;
    }, [templates]);

    const setField = (module: PdfModule, field: 'label' | 'tooltip', value: string) =>
        draft && setEdits({ ...draft, [module]: { ...draft[module], [field]: value } });

    const missingLabel = draft ? PDF_MODULES.filter((m) => !draft[m].label.trim()) : [];
    const busy = save.isPending || reset.isPending;

    const finish = async (action: () => Promise<unknown>, message: string) => {
        setError(null);
        try {
            await action();
            await queryClient.invalidateQueries({ queryKey: queryKeys.pdfTemplates.printButtons() });
            onSaved(message);
            close();
        } catch (err) {
            setError(errorMessage(err, 'The print buttons could not be saved.'));
        }
    };

    return (
        <Dialog open={open} onClose={busy ? undefined : close} maxWidth="md" fullWidth fullScreen={phone} slotProps={{ paper: { sx: { borderRadius: phone ? 0 : '12px' } } }}>
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 700, color: 'var(--crm-slate-900)', pb: 0.5 }}>Print buttons</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, pt: '4px !important' }}>
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>
                    The text and tooltip of the PDF button on each module&apos;s records. A module shows the button only while it has at least one active
                    template; users pick the template in the button&apos;s menu when there are several.
                </Typography>
                <ErrorAlert error={query.isError ? errorMessage(query.error, 'The print buttons could not be loaded.') : error} />
                {!draft
                    ? PDF_MODULES.map((m) => <Skeleton key={m} variant="rounded" height={64} />)
                    : PDF_MODULES.map((m) => {
                          const active = activeCount.get(m) ?? 0;
                          return (
                              <Box
                                  key={m}
                                  sx={{
                                      display: 'grid',
                                      gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '170px minmax(0, 1fr) minmax(0, 1.6fr)' },
                                      gap: { xs: 1, md: 1.5 },
                                      alignItems: 'start',
                                      p: 1.5,
                                      borderRadius: '10px',
                                      border: '1px solid var(--mui-palette-border-main)',
                                      backgroundColor: 'var(--mui-palette-background-subtle)',
                                  }}
                              >
                                  <Box sx={{ minWidth: 0, pt: { md: 0.75 } }}>
                                      <Typography sx={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>{PDF_MODULE_LABELS[m]}</Typography>
                                      <Box sx={{ mt: 0.5 }}>
                                          {active > 0 ? (
                                              <StatusChip tone="active">
                                                  Shown · {active} template{active === 1 ? '' : 's'}
                                              </StatusChip>
                                          ) : (
                                              <StatusChip tone="inactive">Hidden · no active template</StatusChip>
                                          )}
                                      </Box>
                                  </Box>
                                  <TextField
                                      size="small"
                                      label="Button text"
                                      required
                                      value={draft[m].label}
                                      onChange={(e) => setField(m, 'label', e.target.value)}
                                      error={!draft[m].label.trim()}
                                      helperText={!draft[m].label.trim() ? 'Button text is required.' : `${draft[m].label.length}/${PRINT_BUTTON_LABEL_MAX}`}
                                      slotProps={{
                                          htmlInput: { maxLength: PRINT_BUTTON_LABEL_MAX },
                                          input: { startAdornment: <PictureAsPdfOutlinedIcon sx={{ fontSize: 16, mr: 0.75, color: 'var(--mui-palette-text-muted)' }} /> },
                                      }}
                                      sx={inputSx}
                                  />
                                  <TextField
                                      size="small"
                                      label="Tooltip"
                                      value={draft[m].tooltip}
                                      onChange={(e) => setField(m, 'tooltip', e.target.value)}
                                      helperText={draft[m].tooltip ? `${draft[m].tooltip.length}/${PRINT_BUTTON_TOOLTIP_MAX}` : 'Optional. Shown when users point at the button.'}
                                      slotProps={{ htmlInput: { maxLength: PRINT_BUTTON_TOOLTIP_MAX } }}
                                      sx={inputSx}
                                  />
                              </Box>
                          );
                      })}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button
                    onClick={() => void finish(() => reset.mutateAsync(), 'Print buttons back to the built-in text')}
                    disabled={busy || !query.data || query.data.isDefault}
                    sx={{ ...secondaryButtonSx, mr: 'auto' }}
                >
                    Use built-in text
                </Button>
                <Button onClick={close} disabled={busy} sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button
                    variant="contained"
                    onClick={() => draft && void finish(() => save.mutateAsync(draft), 'Print buttons saved')}
                    disabled={busy || !draft || missingLabel.length > 0}
                    sx={primaryButtonSx}
                >
                    Save
                </Button>
            </DialogActions>
        </Dialog>
    );
}
