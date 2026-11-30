'use client';

import { useEffect } from 'react';

const isNumberInput = (el: EventTarget | null): el is HTMLInputElement =>
    el instanceof HTMLInputElement && el.type === 'number';

/**
 * Stops the mouse wheel from changing a focused number field, app-wide (CRM-187). Browsers step the value when the
 * wheel turns over a focused `type="number"` input, so scrolling a form could silently edit a Quantity or Amount.
 * The field loses focus instead, and the wheel scrolls the page or dialog as it would anywhere else. Keyboard arrow
 * up / down still step the value. The spinner arrows themselves are hidden in `globals.css`.
 */
export function NumberInputWheelGuard() {
    useEffect(() => {
        const onWheel = (e: WheelEvent) => {
            const input = e.target;
            if (isNumberInput(input) && document.activeElement === input) input.blur();
        };
        document.addEventListener('wheel', onWheel, { passive: true, capture: true });
        return () => document.removeEventListener('wheel', onWheel, { capture: true });
    }, []);
    return null;
}
