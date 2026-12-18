import { createContext, useContext } from 'react';
import { keyframes } from '@mui/material/styles';

/**
 * The CRM's motion (dashboard CRM-594, Reports page charts CRM-610): cards rise in one after another, numbers count
 * up, chart marks draw in, and a number that changed on a refresh glows once. Everything here is CSS on `transform`, `opacity` and `clip-path`
 * (no layout work, no library), and every helper returns nothing while motion is off, so a still dashboard carries
 * no animation at all.
 */

/** Whether the page under it moves (the dashboard, a report's page); off everywhere else. */
export const MotionContext = createContext(false);
export const useMotion = (): boolean => useContext(MotionContext);

const EASE = 'cubic-bezier(0.2, 0.7, 0.2, 1)';
/** Cards after this one rise together, so a long dashboard is never slow to arrive. */
const CASCADE_MAX = 10;
const CASCADE_STEP_MS = 50;

const rise = keyframes`
    from { opacity: 0; transform: translateY(16px) scale(0.985); }
    to { opacity: 1; transform: none; }
`;
const growRight = keyframes`
    from { clip-path: inset(0 100% 0 0); }
    to { clip-path: inset(0 0 0 0); }
`;
const growUp = keyframes`
    from { clip-path: inset(100% 0 0 0); }
    to { clip-path: inset(0 0 0 0); }
`;
const fadeIn = keyframes`
    from { opacity: 0; }
    to { opacity: 1; }
`;
const glow = keyframes`
    0% { box-shadow: 0 0 0 0 rgb(var(--crm-accent-rgb) / 0.45); }
    100% { box-shadow: 0 0 0 12px rgb(var(--crm-accent-rgb) / 0); }
`;
const spin = keyframes`
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
`;
const beat = keyframes`
    0%, 100% { transform: scale(1); opacity: 1; }
    50% { transform: scale(1.5); opacity: 0.55; }
`;

/** A card's entrance: the `index`-th card of its group rises a moment after the one before it. */
export const riseSx = (motion: boolean, index = 0) =>
    motion ? ({ animation: `${rise} 480ms ${EASE} both`, animationDelay: `${Math.min(index, CASCADE_MAX) * CASCADE_STEP_MS}ms` } as const) : null;

/** A card that lifts under the pointer. */
export const liftSx = (motion: boolean) =>
    motion
        ? ({
              transition: `transform 200ms ${EASE}, box-shadow 200ms ${EASE}, border-color 200ms ${EASE}`,
              '@media (hover: hover)': { '&:hover': { transform: 'translateY(-2px)', boxShadow: '0 2px 4px rgb(15 23 42 / 0.06), 0 12px 28px -8px rgb(15 23 42 / 0.2)' } },
          } as const)
        : null;

/** One glow around an element whose number just changed (give the element a new `key` to play it again). */
export const glowSx = (motion: boolean) => (motion ? ({ animation: `${glow} 900ms ease-out 1` } as const) : null);

/** An icon that turns while `active` (the Refresh button while the page is being read). */
export const spinSx = (motion: boolean, active: boolean) => (motion && active ? ({ animation: `${spin} 900ms linear infinite` } as const) : null);

/** The slow beat of a "live" dot. */
export const beatSx = (motion: boolean) => (motion ? ({ animation: `${beat} 2.4s ease-in-out infinite` } as const) : null);

/**
 * Around chart marks (`data-mark`): they draw in when the chart appears and glide to their new size when the numbers
 * change. `ReportChart` wears it itself, so every report chart moves wherever motion is on.
 */
export const chartMotionSx = (motion: boolean) =>
    motion
        ? ({
              '& [data-mark="bar"]': { animation: `${growRight} 720ms ${EASE} both`, transition: `width 600ms ${EASE}, left 600ms ${EASE}` },
              '& [data-mark="column"]': { animation: `${growUp} 720ms ${EASE} both`, transition: `height 600ms ${EASE}, bottom 600ms ${EASE}` },
              '& [data-mark="line"]': { animation: `${growRight} 1000ms ${EASE} both` },
              '& [data-mark="area"]': { animation: `${fadeIn} 900ms ease-out 300ms both` },
              '& [data-mark="slice"]': { animation: `${fadeIn} 700ms ease-out both` },
          } as const)
        : null;
