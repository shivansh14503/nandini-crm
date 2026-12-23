'use client';

import { useState } from 'react';
import { Box } from '@mui/material';
import type { DashboardDto } from '@/types/dashboard.types';
import { dash, type, type Sx } from '../../kit/dash';
import { failureText } from '../../screens/ScreenGate';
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

/** Before somebody's own version of a role dashboard goes. */
export const ResetQuestion = ({ dashboard, onReset, onClose }: { dashboard: DashboardDto; onReset: () => Promise<unknown>; onClose: () => void }) => (
    <Question title="Reset to your role’s default?" text={`Your own version of “${dashboard.name}” goes, and your role’s comes back.`} action="Reset" doing="Resetting…" run={onReset} otherwise="Couldn’t reset it. Try again." onClose={onClose} />
);

/** The save was refused: a newer version is stored than the one these changes were made to. */
export const NewerQuestion = ({ onLoad, onClose }: { onLoad: () => Promise<unknown>; onClose: () => void }) => (
    <Question title="Somebody else changed this dashboard" text="Their version is saved, yours isn’t. Loading theirs drops your changes." action="Load theirs" doing="Loading…" run={onLoad} otherwise="Couldn’t read it. Try again." onClose={onClose} />
);
