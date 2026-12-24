'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ScreenInput } from '@/types/dashboard.types';

/**
 * What is pressed on one dashlet and narrows another: a figure of a row of tiles and the list beside it. It holds between
 * dashlets of one board that count the same, so that the list has as many rows as the figure says.
 */

interface Picks {
    held: ReadonlyMap<string, string>;
    hold: (key: string, value: string | null) => void;
    /** What the lists on the board obey, and how many of them each. */
    heard: ReadonlyMap<string, number>;
    hear: (key: string) => () => void;
}

const PicksContext = createContext<Picks>({ held: new Map(), hold: () => undefined, heard: new Map(), hear: () => () => undefined });

export function PicksProvider({ children }: { children: ReactNode }) {
    const [held, setHeld] = useState<ReadonlyMap<string, string>>(new Map());
    const [heard, setHeard] = useState<ReadonlyMap<string, number>>(new Map());
    const hold = useCallback(
        (key: string, value: string | null) =>
            setHeld((before) => {
                const after = new Map(before);
                if (value === null) after.delete(key);
                else after.set(key, value);
                return after;
            }),
        [],
    );
    const hear = useCallback((key: string) => {
        const count = (by: number) => setHeard((before) => new Map(before).set(key, (before.get(key) ?? 0) + by));
        count(1);
        return () => count(-1);
    }, []);
    const picks = useMemo((): Picks => ({ held, hold, heard, hear }), [held, hold, heard, hear]);
    return <PicksContext value={picks}>{children}</PicksContext>;
}

/** What a dashlet counts, as text: fields added to its rows make it no other list. */
function countedBy(input: ScreenInput | null): string {
    const records = Object.entries(input?.records ?? {}).flatMap(([module, { conditions, within }]) => (conditions || within ? [[module, { conditions, within }]] : []));
    return JSON.stringify(input && { ...input, records });
}

/**
 * The pick called `name` among the dashlets that count the same as `input`; null = nothing is narrowed. `obeys`: the caller is a list
 * that narrows itself to it. `heard`: there is such a list on the board, so that a press has something to narrow.
 */
export function usePick<K extends string>(name: string, input: ScreenInput | null, obeys = false): [K | null, (next: K | null) => void, heard: boolean] {
    const { held, hold, heard, hear } = useContext(PicksContext);
    const key = `${name} ${countedBy(input)}`;
    useEffect(() => (obeys ? hear(key) : undefined), [obeys, hear, key]);
    return [(held.get(key) as K | undefined) ?? null, (next) => hold(key, next), (heard.get(key) ?? 0) > 0];
}
