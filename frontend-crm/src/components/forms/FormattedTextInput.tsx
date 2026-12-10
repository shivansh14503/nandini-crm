'use client';

import React, { useEffect, useRef } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Box, FormHelperText, IconButton, Tooltip, type SxProps, type Theme } from '@mui/material';
import FormatBoldRoundedIcon from '@mui/icons-material/FormatBoldRounded';
import FormatItalicRoundedIcon from '@mui/icons-material/FormatItalicRounded';
import FormatUnderlinedRoundedIcon from '@mui/icons-material/FormatUnderlinedRounded';
import StrikethroughSRoundedIcon from '@mui/icons-material/StrikethroughSRounded';
import FormatListBulletedRoundedIcon from '@mui/icons-material/FormatListBulletedRounded';
import FormatListNumberedRoundedIcon from '@mui/icons-material/FormatListNumberedRounded';
import { normalizeFormattedText, plainToFormattedText } from '@/lib/pdf-document/formattedText';
import { LONG_TEXT_MAX_ROWS, LONG_TEXT_MIN_ROWS } from './LongTextInput';
import { formattedTextSx } from '../common/FormattedText';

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

const LINE_HEIGHT = 1.5;

type ToolKey = 'bold' | 'italic' | 'underline' | 'strike' | 'bulletList' | 'orderedList';

const TOOLS: { key: ToolKey; title: string; icon: React.ReactNode; run: (editor: Editor) => void }[] = [
    { key: 'bold', title: 'Bold (Ctrl+B)', icon: <FormatBoldRoundedIcon sx={{ fontSize: 18 }} />, run: (e) => e.chain().focus().toggleBold().run() },
    { key: 'italic', title: 'Italic (Ctrl+I)', icon: <FormatItalicRoundedIcon sx={{ fontSize: 18 }} />, run: (e) => e.chain().focus().toggleItalic().run() },
    { key: 'underline', title: 'Underline (Ctrl+U)', icon: <FormatUnderlinedRoundedIcon sx={{ fontSize: 18 }} />, run: (e) => e.chain().focus().toggleUnderline().run() },
    { key: 'strike', title: 'Strikethrough', icon: <StrikethroughSRoundedIcon sx={{ fontSize: 18 }} />, run: (e) => e.chain().focus().toggleStrike().run() },
    { key: 'bulletList', title: 'Bulleted list', icon: <FormatListBulletedRoundedIcon sx={{ fontSize: 18 }} />, run: (e) => e.chain().focus().toggleBulletList().run() },
    { key: 'orderedList', title: 'Numbered list', icon: <FormatListNumberedRoundedIcon sx={{ fontSize: 18 }} />, run: (e) => e.chain().focus().toggleOrderedList().run() },
];

/**
 * Long text that keeps its formatting (Jira CRM-383): the quotation's Payment Terms / Terms & Condition descriptions
 * and the dropdown templates that fill them. Bold, italic, underline, strikethrough, bulleted and numbered lists, from
 * the toolbar or the usual shortcuts; pasted text keeps those and loses anything else. Like {@link LongTextInput} it
 * starts 3 lines tall, grows to 10, then scrolls, and has no character limit. Older plain text opens with its lines.
 */
export function FormattedTextInput({ value, onChange, onBlur, label, placeholder, disabled = false, error, sx }: FormattedTextInputProps) {
    // The last value this editor reported, so a value set from outside (a template picked) replaces the content
    // while the user's own typing doesn't reset the cursor.
    const reported = useRef(value);
    const onChangeRef = useRef(onChange);
    const onBlurRef = useRef(onBlur);
    useEffect(() => {
        onChangeRef.current = onChange;
        onBlurRef.current = onBlur;
    }, [onChange, onBlur]);

    const editor = useEditor({
        immediatelyRender: false,
        editable: !disabled,
        extensions: [
            StarterKit.configure({
                heading: false,
                blockquote: false,
                codeBlock: false,
                code: false,
                horizontalRule: false,
                link: false,
                // No empty paragraph added after a list: what is typed is what is stored.
                trailingNode: false,
            }),
        ],
        content: plainToFormattedText(value ?? ''),
        editorProps: { attributes: { 'aria-label': label, 'aria-multiline': 'true', role: 'textbox' } },
        onUpdate: ({ editor: e }) => {
            const next = normalizeFormattedText(e.getHTML());
            reported.current = next;
            onChangeRef.current(next);
        },
        onBlur: () => onBlurRef.current?.(),
    });

    useEffect(() => {
        if (!editor || value === reported.current) return;
        reported.current = value;
        editor.commands.setContent(plainToFormattedText(value ?? ''), { emitUpdate: false });
    }, [editor, value]);

    useEffect(() => {
        // No update event: switching editability is not an edit.
        if (editor && editor.isEditable === disabled) editor.setEditable(!disabled, false);
    }, [editor, disabled]);

    const state = useEditorState({
        editor,
        selector: ({ editor: e }) =>
            e
                ? {
                      empty: e.isEmpty,
                      focused: e.isFocused,
                      active: Object.fromEntries(TOOLS.map((t) => [t.key, e.isActive(t.key)])) as Record<ToolKey, boolean>,
                  }
                : null,
    });

    const hasError = Boolean(error);

    return (
        <Box sx={[{ minWidth: 0, width: '100%' }, ...(Array.isArray(sx) ? sx : [sx])]}>
            <Box
                sx={{
                    border: '1px solid',
                    borderColor: hasError ? 'var(--mui-palette-error-main)' : state?.focused ? 'var(--mui-palette-primary-main)' : 'var(--mui-palette-border-main)',
                    boxShadow: state?.focused ? '0 0 0 1px var(--mui-palette-primary-main) inset' : 'none',
                    borderRadius: '8px',
                    backgroundColor: disabled ? 'var(--mui-palette-background-subtle)' : 'var(--mui-palette-background-paper)',
                    transition: 'border-color 0.15s ease',
                    '&:hover': disabled || state?.focused || hasError ? {} : { borderColor: 'var(--mui-palette-primary-main)' },
                    overflow: 'hidden',
                }}
            >
                <Box
                    role="toolbar"
                    aria-label={`Formatting for ${label}`}
                    sx={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 0.25,
                        px: 0.5,
                        py: 0.25,
                        borderBottom: '1px solid var(--mui-palette-border-light)',
                        backgroundColor: 'var(--mui-palette-background-subtle)',
                    }}
                >
                    {TOOLS.map((tool) => {
                        const active = Boolean(state?.active[tool.key]);
                        return (
                            <Tooltip key={tool.key} title={tool.title}>
                                <span>
                                    <IconButton
                                        size="small"
                                        aria-label={tool.title}
                                        aria-pressed={active}
                                        disabled={disabled || !editor}
                                        // Keep the selection in the editor while clicking.
                                        onMouseDown={(e) => e.preventDefault()}
                                        onClick={() => editor && tool.run(editor)}
                                        sx={{
                                            width: 32,
                                            height: 32,
                                            borderRadius: '6px',
                                            color: active ? 'var(--crm-text-blue-700)' : 'var(--mui-palette-text-secondary)',
                                            backgroundColor: active ? 'var(--mui-palette-primary-soft)' : 'transparent',
                                            transition: 'all 0.15s ease',
                                            '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' },
                                        }}
                                    >
                                        {tool.icon}
                                    </IconButton>
                                </span>
                            </Tooltip>
                        );
                    })}
                </Box>
                <Box
                    sx={{
                        position: 'relative',
                        px: 1.75,
                        py: 1,
                        fontSize: '0.85rem',
                        lineHeight: LINE_HEIGHT,
                        color: 'var(--mui-palette-text-primary)',
                        minHeight: `calc(${LONG_TEXT_MIN_ROWS * LINE_HEIGHT}em + 16px)`,
                        maxHeight: `calc(${LONG_TEXT_MAX_ROWS * LINE_HEIGHT}em + 16px)`,
                        overflowY: 'auto',
                        cursor: disabled ? 'default' : 'text',
                        '& .tiptap': { outline: 'none', minHeight: `${LONG_TEXT_MIN_ROWS * LINE_HEIGHT}em`, overflowWrap: 'anywhere', wordBreak: 'break-word' },
                        ...formattedTextSx,
                    }}
                    onClick={() => {
                        if (!disabled && editor && !editor.isFocused) editor.commands.focus();
                    }}
                >
                    {state?.empty && placeholder && (
                        <Box
                            aria-hidden
                            sx={{ position: 'absolute', top: 8, left: 14, right: 14, color: 'var(--mui-palette-text-muted)', pointerEvents: 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                        >
                            {placeholder}
                        </Box>
                    )}
                    <EditorContent editor={editor} />
                </Box>
            </Box>
            {hasError && <FormHelperText error sx={{ mt: '3px', mx: '14px' }}>{error}</FormHelperText>}
        </Box>
    );
}
