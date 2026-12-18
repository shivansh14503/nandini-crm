'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useMotion } from './motion';

const DURATION_MS = 900;
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

interface CountUpProps {
    value: number;
    /** Turns each step into text, so money and grouping look the same all the way. */
    format: (value: number) => string;
    /** Decimal places the steps keep (0 for counts). */
    decimals?: number;
}

const srOnly = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' } as const;

function Counting({ value, format, decimals = 0 }: CountUpProps) {
    const [shown, setShown] = useState(0);
    const at = useRef(0);

    useEffect(() => {
        const start = at.current;
        if (start === value) return;
        const began = performance.now();
        const factor = 10 ** decimals;
        let frame = requestAnimationFrame(function step(now: number) {
            // A frame stamped just before the effect ran would count backwards first.
            const t = Math.min(1, Math.max(0, (now - began) / DURATION_MS));
            const next = t === 1 ? value : Math.round((start + (value - start) * easeOutCubic(t)) * factor) / factor;
            at.current = next;
            setShown(next);
            if (t < 1) frame = requestAnimationFrame(step);
        });
        return () => cancelAnimationFrame(frame);
    }, [value, decimals]);

    return (
        <>
            <span aria-hidden>{format(shown)}</span>
            <span style={srOnly}>{format(value)}</span>
        </>
    );
}

/**
 * A number that counts up to its value when it appears, and on to a new value when it changes (CRM-594). Still while
 * motion is off; screen readers always read the final value.
 */
export function CountUp(props: CountUpProps) {
    return useMotion() ? <Counting {...props} /> : <>{props.format(props.value)}</>;
}
