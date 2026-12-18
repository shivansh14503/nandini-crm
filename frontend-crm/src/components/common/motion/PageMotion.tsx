'use client';

import React from 'react';
import { MotionContext } from './motion';
import { useReducedMotion } from './motionPreference';

/**
 * Lets what is under it move (CRM-610, the Reports page charts), unless motion is reduced on this device: the same
 * rule as the dashboard, whose Reduce motion switch stills this too.
 */
export function PageMotion({ children }: { children: React.ReactNode }) {
    const reducedMotion = useReducedMotion();
    return <MotionContext.Provider value={!reducedMotion}>{children}</MotionContext.Provider>;
}
