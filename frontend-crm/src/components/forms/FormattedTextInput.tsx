'use client';

import React from 'react';
import { Button, Typography, type SxProps, type Theme } from '@mui/material';
import { lazyCode, useLazyCode } from '@/hooks/useLazyCode';
import { FormattedText } from '../common/FormattedText';
import { FormattedTextFrame } from './FormattedTextFrame';

export interface FormattedTextInputProps {
    /** Stored value: formatted text (the HTML subset of `lib/pdf-document/formattedText`) or older plain text. */
    value: string;
    /** The formatted text ('' when it holds no text). */
    onChange: (value: string) => void;
    onBlur?: () => void;
    /** Names the editor for screen readers. */
    label: string;
    placeholder?: string;
    disabled?: boolean;
    /** Error message under the field. */
    error?: React.ReactNode;
    sx?: SxProps<Theme>;
}

// The editor (TipTap, about 400 KB) is fetched when a formatted text field is first shown, not with every form
// (CRM-760): only the quotation's two descriptions and the dropdown templates that fill them use it.
const editorCode = lazyCode(() => import('./FormattedTextEditor').then((m) => m.FormattedTextEditor));

/**
 * Long text that keeps its formatting (Jira CRM-383): the quotation's Payment Terms / Terms & Condition descriptions
 * and the dropdown templates that fill them. Bold, italic, underline, strikethrough, bulleted and numbered lists, from
 * the toolbar or the usual shortcuts; pasted text keeps those and loses anything else. Like {@link LongTextInput} it
 * starts 3 lines tall, grows to 10, then scrolls, and has no character limit. Older plain text opens with its lines.
 *
 * Until the editor's code is here the field shows its text in the same box, read only. If the code can't be fetched
 * the box says so and offers another try; the form around it keeps working.
 */
export function FormattedTextInput(props: FormattedTextInputProps) {
    const { loaded: Editor, failed, retry } = useLazyCode(editorCode, true);
    if (Editor) return <Editor {...props} />;

    const { value, label, placeholder, disabled = false, error, sx } = props;
    return (
        <FormattedTextFrame
            label={label}
            placeholder={placeholder}
            empty={!value}
            disabled={disabled}
            busy={!failed}
            error={error}
            sx={sx}
            toolbar={
                failed && (
                    <>
                        <Typography variant="caption" sx={{ pl: 1, color: 'var(--mui-palette-text-secondary)' }}>
                            Couldn&apos;t load the editor.
                        </Typography>
                        <Button size="small" onClick={retry} sx={{ textTransform: 'none', fontWeight: 600, minHeight: 32 }}>
                            Try again
                        </Button>
                    </>
                )
            }
        >
            <FormattedText value={value ?? ''} />
        </FormattedTextFrame>
    );
}
