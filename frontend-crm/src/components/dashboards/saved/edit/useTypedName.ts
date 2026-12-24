import { useEffect, useState } from 'react';

/** Between the letters of a name the board isn't drawn anew. */
const PAUSE_MS = 300;

/** The name of a dashlet while it is typed: `onName` gets it once the typing rests, or at once with `settle`. */
export function useTypedName(title: string | null, onName: (title: string | null) => void) {
    /** Null: nothing is being typed, and the box shows the name the dashlet has. */
    const [typed, setTyped] = useState<string | null>(null);
    const waits = typed !== null && typed !== (title ?? '');
    useEffect(() => {
        if (!waits) return;
        const timer = setTimeout(() => onName(typed || null), PAUSE_MS);
        return () => clearTimeout(timer);
    }, [waits, typed, onName]);
    return {
        text: typed ?? title ?? '',
        /** What is typed isn't handed on yet. */
        waits,
        type: setTyped,
        settle: () => {
            const name = typed?.trim() || null;
            if (typed !== null && name !== title) onName(name);
            setTyped(null);
        },
    };
}
