'use client';

import React from 'react';
import { isDuplicateBlock, isDuplicateWarning } from '@/services/duplicate.service';
import type { DuplicateMatch, DuplicatePayload } from '@/types/duplicates.types';
import { DuplicateWarningDialog } from './DuplicateWarningDialog';

/** A save may warn more than once (Convert Lead: the organization, then the contact). */
const MAX_ROUNDS = 3;

type Choice = { kind: 'confirm' } | { kind: 'cancel' } | { kind: 'pick'; match: DuplicateMatch };

export interface DuplicateConfirmOptions {
    /** "Use this one" on visible matches: the save stops and the caller links the picked record. */
    onPick?: (match: DuplicateMatch) => void;
    /** Which matches can be picked (default: every visible one). */
    canPick?: (match: DuplicateMatch) => boolean;
}

export interface DuplicateConfirm {
    /** Render it once in the form. */
    dialog: React.ReactNode;
    /**
     * Runs `save(ack)`; on a 409 DUPLICATE_WARNING shows the matches and, on "Save anyway", runs it again with the
     * warning's token added to `ack`. Resolves `undefined` when the user goes back or picks a record. A 409
     * DUPLICATE_RECORD (a Block rule) shows the same list with only "Go back", then is thrown to the caller's handler,
     * which marks `errors[].path` inline. Any other error is thrown as is.
     */
    saveWithDuplicateConfirm: <R>(save: (ack: string[]) => Promise<R>, opts?: DuplicateConfirmOptions) => Promise<R | undefined>;
}

/**
 * Duplicate rules (DAT-01): server first. A form saves as usual; when the save answers 409 DUPLICATE_WARNING the user
 * sees the possible duplicates and may save anyway (the server re-checks and audits it) or go back. The as-you-type
 * notes (`useDuplicateFieldCheck`) already show matches while the user types.
 */
export function useDuplicateConfirm(): DuplicateConfirm {
    const [prompt, setPrompt] = React.useState<{ payload: DuplicatePayload; opts?: DuplicateConfirmOptions; blocked: boolean; resolve: (choice: Choice) => void } | null>(null);

    // An unmounting form must not leave a save waiting forever.
    const pendingRef = React.useRef<((choice: Choice) => void) | null>(null);
    React.useEffect(
        () => () => {
            pendingRef.current?.({ kind: 'cancel' });
        },
        []
    );

    const ask = React.useCallback(
        (payload: DuplicatePayload, opts?: DuplicateConfirmOptions, blocked = false) =>
            new Promise<Choice>((resolve) => {
                const finish = (choice: Choice) => {
                    pendingRef.current = null;
                    setPrompt(null);
                    resolve(choice);
                };
                pendingRef.current = finish;
                setPrompt({ payload, opts, blocked, resolve: finish });
            }),
        []
    );

    const saveWithDuplicateConfirm = React.useCallback(
        async <R,>(save: (ack: string[]) => Promise<R>, opts?: DuplicateConfirmOptions): Promise<R | undefined> => {
            const tokens: string[] = [];
            for (let round = 1; ; round++) {
                try {
                    return await save([...tokens]);
                } catch (err) {
                    // Refused by a Block rule: show which records it duplicates (with View), then let the form mark the fields.
                    const refused = isDuplicateBlock(err) ? (err.details?.duplicates as DuplicatePayload | undefined) : undefined;
                    if (refused?.matches.some((m) => m.action === 'block')) {
                        const choice = await ask({ ...refused, matches: refused.matches.filter((m) => m.action === 'block') }, opts, true);
                        if (choice.kind === 'pick') {
                            opts?.onPick?.(choice.match);
                            return undefined;
                        }
                        throw err;
                    }
                    if (!isDuplicateWarning(err) || round >= MAX_ROUNDS) throw err;
                    const payload = err.details.duplicates;
                    const token = payload.ackToken;
                    if (!token) throw err;
                    const choice = await ask(payload, opts);
                    if (choice.kind === 'cancel') return undefined;
                    if (choice.kind === 'pick') {
                        opts?.onPick?.(choice.match);
                        return undefined;
                    }
                    tokens.push(token);
                }
            }
        },
        [ask]
    );

    const warnMatches = React.useMemo(() => (prompt ? prompt.payload.matches.filter((m) => m.action !== 'allow') : []), [prompt]);
    const dialog = (
        <DuplicateWarningDialog
            open={Boolean(prompt)}
            matches={warnMatches}
            moreCount={prompt?.payload.moreCount ?? 0}
            onCancel={() => prompt?.resolve({ kind: 'cancel' })}
            onConfirm={() => prompt?.resolve({ kind: 'confirm' })}
            blocked={prompt?.blocked}
            onPick={prompt?.opts?.onPick ? (match) => prompt.resolve({ kind: 'pick', match }) : undefined}
            canPick={prompt?.opts?.canPick}
        />
    );

    return { dialog, saveWithDuplicateConfirm };
}
