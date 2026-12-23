import { dash, HOVER, tint, type Sx } from '../kit/dash';

/** The controls in a dashboard's header: one height, one shape. */
export const PILL_HEIGHT = 36;

export const pillSx: Sx = {
    height: PILL_HEIGHT,
    borderRadius: '10px',
    border: `1px solid ${dash.line}`,
    backgroundColor: dash.card,
    color: dash.ink,
    fontSize: '0.8125rem',
    fontWeight: 600,
    boxShadow: dash.shadowCard,
    transition: `border-color ${HOVER}, background-color ${HOVER}, color ${HOVER}`,
    '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
    // A finger needs more room than a pointer.
    '@media (pointer: coarse)': { height: 40 },
};

/** The same shape for a MUI field (a Select or an Autocomplete). */
export const pillFieldSx: Sx = {
    '& .MuiOutlinedInput-root': { ...pillSx, border: 0, minHeight: 0, py: '0 !important', '&.Mui-focused': { color: dash.ink } },
    '& .MuiOutlinedInput-notchedOutline': { borderColor: dash.line, transition: `border-color ${HOVER}` },
    '& .MuiOutlinedInput-root:hover .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--crm-blue-300)' },
    '& .MuiOutlinedInput-root.Mui-focused .MuiOutlinedInput-notchedOutline': { borderWidth: 1, borderColor: dash.accent, boxShadow: `0 0 0 3px ${tint(dash.accent, 20)}` },
    '& .MuiInputAdornment-root': { mr: '6px', color: dash.muted },
    '& .MuiAutocomplete-popupIndicator, & .MuiSelect-icon': { color: dash.muted },
    '& input': { fontWeight: 600, textOverflow: 'ellipsis' },
};
