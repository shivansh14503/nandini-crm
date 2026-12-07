'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography, useMediaQuery, useTheme } from '@mui/material';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { inputSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { WEB_FORM_HEIGHT_MESSAGE, type WebForm } from '@/types/webForm.types';

/** The form's page address on this CRM. */
export const webFormUrl = (form: Pick<WebForm, 'slug'>): string => (typeof window === 'undefined' ? ROUTES.WEB_FORM(form.slug) : `${window.location.origin}${ROUTES.WEB_FORM(form.slug)}`);

/**
 * The embed code: an iframe of the form's page, built by a small script so the form gets the embedding page's address,
 * its referrer and its UTM tags, and grows to the form's height (the page posts it).
 */
export function embedCode(form: Pick<WebForm, 'slug' | 'title'>): string {
    const url = webFormUrl(form);
    const origin = new URL(url).origin;
    const title = form.title.replace(/["<>\\]/g, '');
    return `<div id="nandini-form-${form.slug}"></div>
<script>
(function () {
  var slug = "${form.slug}", origin = "${origin}";
  var box = document.getElementById("nandini-form-" + slug);
  var here = new URLSearchParams(location.search);
  var q = new URLSearchParams({ embed: "1", page: location.href.slice(0, 500), ref: document.referrer.slice(0, 500) });
  ["source", "medium", "campaign", "term", "content"].forEach(function (t) { var v = here.get("utm_" + t); if (v) q.set("utm_" + t, v); });
  var frame = document.createElement("iframe");
  frame.src = origin + "/web-forms/" + slug + "?" + q.toString();
  frame.title = "${title}";
  frame.style.cssText = "width:100%;min-height:480px;border:0;";
  box.appendChild(frame);
  window.addEventListener("message", function (e) {
    var d = e.data;
    if (e.origin === origin && d && d.type === "${WEB_FORM_HEIGHT_MESSAGE}" && d.slug === slug) frame.style.height = d.height + "px";
  });
})();
</script>`;
}

/** Link and embed code of a form, each with Copy. */
export function WebFormShareDialog({ form, onClose, onCopied }: { form: WebForm; onClose: () => void; onCopied: (what: string, ok: boolean) => void }) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const [url] = useState(() => webFormUrl(form));
    const [code] = useState(() => embedCode(form));

    const copy = (text: string, what: string) =>
        void navigator.clipboard
            ?.writeText(text)
            .then(() => onCopied(what, true))
            .catch(() => onCopied(what, false));

    return (
        <Dialog open onClose={onClose} fullScreen={phone} maxWidth="md" fullWidth slotProps={{ paper: { sx: phone ? undefined : phoneDialogPaperSx } }}>
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 800, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>Share “{form.name}”</DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
                {!form.isActive && <Alert severity="info">This form is off, so its page and the embedded form say it isn’t available. Turn it on in Edit.</Alert>}
                <Box>
                    <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Link</Typography>
                    <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', mb: 1 }}>
                        Share it in emails, ads or social posts. Add UTM tags to see which campaign each lead came from, e.g. ?utm_source=newsletter&amp;utm_campaign=diwali.
                    </Typography>
                    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                        <TextField size="small" value={url} slotProps={{ htmlInput: { readOnly: true, 'aria-label': 'Form link' } }} sx={{ ...inputSx, flex: '1 1 260px' }} onFocus={(e) => e.target.select()} />
                        <Button variant="outlined" startIcon={<ContentCopyRoundedIcon />} sx={secondaryButtonSx} onClick={() => copy(url, 'Link')}>
                            Copy link
                        </Button>
                        <Button variant="outlined" startIcon={<OpenInNewRoundedIcon />} sx={secondaryButtonSx} component="a" href={url} target="_blank" rel="noopener noreferrer">
                            Open
                        </Button>
                    </Box>
                </Box>
                <Box>
                    <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Embed code</Typography>
                    <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', mb: 1 }}>
                        Paste it into your website’s HTML where the form should appear. It passes on the page’s UTM tags and grows to fit the form.
                    </Typography>
                    <Box
                        component="pre"
                        tabIndex={0}
                        aria-label="Embed code"
                        sx={{
                            m: 0,
                            p: 1.5,
                            maxHeight: 260,
                            overflow: 'auto',
                            borderRadius: '10px',
                            border: '1px solid var(--mui-palette-border-main)',
                            backgroundColor: 'var(--mui-palette-background-subtle)',
                            color: 'var(--crm-slate-900)',
                            fontSize: '0.74rem',
                            lineHeight: 1.5,
                            whiteSpace: 'pre',
                        }}
                    >
                        {code}
                    </Box>
                    <Button variant="outlined" startIcon={<ContentCopyRoundedIcon />} sx={{ ...secondaryButtonSx, mt: 1 }} onClick={() => copy(code, 'Embed code')}>
                        Copy embed code
                    </Button>
                </Box>
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5 }}>
                <Button variant="outlined" onClick={onClose} sx={secondaryButtonSx}>
                    Close
                </Button>
            </DialogActions>
        </Dialog>
    );
}
