import { useEffect, useState } from 'react';

/** `value`, updated only after it has stopped changing for `delayMs` (e.g. a search box before it hits the API). */
export function useDebouncedValue<V>(value: V, delayMs = 300): V {
    const [debounced, setDebounced] = useState(value);
    useEffect(() => {
        const timer = setTimeout(() => setDebounced(value), delayMs);
        return () => clearTimeout(timer);
    }, [value, delayMs]);
    return debounced;
}
