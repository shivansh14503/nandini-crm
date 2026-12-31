'use client';

import React, { useEffect, useRef } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { IconButton, Tooltip } from '@mui/material';
import FormatBoldRoundedIcon from '@mui/icons-material/FormatBoldRounded';
import FormatItalicRoundedIcon from '@mui/icons-material/FormatItalicRounded';
import FormatUnderlinedRoundedIcon from '@mui/icons-material/FormatUnderlinedRounded';
import StrikethroughSRoundedIcon from '@mui/icons-material/StrikethroughSRounded';
import FormatListBulletedRoundedIcon from '@mui/icons-material/FormatListBulletedRounded';
import FormatListNumberedRoundedIcon from '@mui/icons-material/FormatListNumberedRounded';
import { normalizeFormattedText, plainToFormattedText } from '@/lib/pdf-document/formattedText';
import { FormattedTextFrame } from './FormattedTextFrame';
import type { FormattedTextInputProps } from './FormattedTextInput';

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
 * The editor behind {@link FormattedTextInput} (TipTap). Never import it directly: `FormattedTextInput` fetches it
 * when a formatted text field is first shown, so the editor's code stays out of every page without such a field.
 */
export function FormattedTextEditor({ value, onChange, onBlur, label, placeholder, disabled = false, error, sx }: FormattedTextInputProps) {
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

    const toolbar = TOOLS.map((tool) => {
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
    });

    return (
        <FormattedTextFrame
            label={label}
            placeholder={placeholder}
            empty={Boolean(state?.empty)}
            focused={Boolean(state?.focused)}
            disabled={disabled}
            error={error}
            sx={sx}
            onTextAreaClick={() => {
                if (!disabled && editor && !editor.isFocused) editor.commands.focus();
            }}
            toolbar={toolbar}
        >
            <EditorContent editor={editor} />
        </FormattedTextFrame>
    );
}
