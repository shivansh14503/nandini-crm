'use client';

import React, { useRef, useState } from 'react';
import { InputBase } from '@mui/material';
import { useBuilder } from '../state/builderState';
import { LAYER_NAME_MAX, renameSelected, type Selection } from '../state/docOps';

/**
 * The name of a section or block being typed in place of its label (Layers rows, the Styling header; CRM-403): Enter
 * or clicking away saves, Esc cancels, and an empty name brings the default one back.
 */
export function RenameInput({ selection, name, placeholder, onDone, fontSize = '0.8rem' }: { selection: Selection; name: string; placeholder: string; onDone: () => void; fontSize?: string }) {
    const { edit } = useBuilder();
    const [value, setValue] = useState(name);
    const done = useRef(false);
    const finish = (save: boolean) => {
        if (done.current) return;
        done.current = true;
        onDone();
        if (save && value.replace(/\s+/g, ' ').trim() !== name) edit((d) => renameSelected(d, selection, value));
    };
    return (
        <InputBase
            autoFocus
            value={value}
            placeholder={placeholder}
            onChange={(e) => setValue(e.target.value)}
            onFocus={(e) => e.target.select()}
            onBlur={() => finish(true)}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') finish(true);
                else if (e.key === 'Escape') finish(false);
            }}
            inputProps={{ 'aria-label': 'Name', maxLength: LAYER_NAME_MAX }}
            sx={{
                flex: 1,
                minWidth: 0,
                fontSize,
                px: 0.75,
                borderRadius: '6px',
                border: '1px solid var(--mui-palette-primary-main)',
                backgroundColor: 'var(--mui-palette-background-paper)',
                boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.22)',
                '& input': { py: '3px' },
            }}
        />
    );
}
