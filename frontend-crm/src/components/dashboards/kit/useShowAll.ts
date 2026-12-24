import { useState } from 'react';

/**
 * Whether a list shows all of its rows: once "Show all" was pressed, for as long as it is made for the same number of rows
 * (`limit`) and holds the same (`what`). Another number set for it shows at once.
 */
export function useShowAll(limit: number, what = ''): [all: boolean, showAll: () => void] {
    const [opened, setOpened] = useState<string | null>(null);
    const now = `${limit} ${what}`;
    return [opened === now, () => setOpened(now)];
}
