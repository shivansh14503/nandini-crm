import { useState } from 'react';

/**
 * Whether a list shows all of its rows: once "Show all" was pressed, until it is made for another number of rows (`limit`)
 * or holds something else (`what`). Then it is closed, also when it comes back to what it was.
 */
export function useShowAll(limit: number, what = ''): [all: boolean, showAll: () => void] {
    const [opened, setOpened] = useState<string | null>(null);
    const now = `${limit} ${what}`;
    if (opened !== null && opened !== now) setOpened(null);
    return [opened === now, () => setOpened(now)];
}
