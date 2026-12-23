import { createContext, useContext } from 'react';
import { keyframes } from '@mui/material/styles';

/**
 * The motion of the Reports page charts (CRM-594, CRM-610): numbers count up and chart marks draw in. Everything here is
 * CSS (no library), and nothing is added while motion is off, so a still page carries no animation at all.
 */

/** Whether the page under it moves (a report's page); off everywhere else. */
export const MotionContext = createContext(false);
export const useMotion = (): boolean => useContext(MotionContext);

const EASE = 'cubic-bezier(0.2, 0.7, 0.2, 1)';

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
