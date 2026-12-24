'use client';

import { useState } from 'react';
import { Box } from '@mui/material';
import { dash, type, type Sx } from '../../kit/dash';
import { failureText } from '../../kit/failureText';
import { DialogFrame } from '../dialogs/DialogFrame';

interface QuestionProps {
    title: string;
    text: string;
    action: string;
    doing: string;
    /** Does it. What it throws is shown in the dialog, which stays open. */
    run: () => Promise<unknown>;
    otherwise: string;
    onClose: () => void;
}

const textSx: Sx = { ...type.body, color: dash.ink2, overflowWrap: 'anywhere' };

function Question({ title, text, action, doing, run, otherwise, onClose }: QuestionProps) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const go = async () => {
        setBusy(true);
        setError(null);
        try {
            await run();
        } catch (failure) {
            setError(failureText(failure, otherwise));
            setBusy(false);
        }
    };
    return (
        <DialogFrame title={title} action={action} doing={doing} confirm busy={busy} width={420} error={error} onSubmit={() => void go()} onClose={onClose}>
            <Box sx={textSx}>{text}</Box>
        </DialogFrame>
    );
}

/** The save was refused: a newer version is stored than the one these changes were made to. `own`: nobody else can have saved it, so it was made in another window. */
export const NewerQuestion = ({ own, onLoad, onClose }: { own: boolean; onLoad: () => Promise<unknown>; onClose: () => void }) => (
    <Question
        title={own ? 'Changed in another window' : 'Somebody else changed this dashboard'}
        text={own ? 'That version is saved, this one isn’t. Loading it drops what you changed here.' : 'Their version is saved, yours isn’t. Loading theirs drops your changes.'}
        action={own ? 'Load it' : 'Load theirs'}
        doing="Loading…"
        run={onLoad}
        otherwise="Couldn’t read it. Try again."
        onClose={onClose}
    />
);
