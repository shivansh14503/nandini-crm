/** Button and dialog styles of the version loop (as the activity drawer's actions look). */

export const outlinedButtonSx = {
    textTransform: 'none',
    fontWeight: 600,
    fontSize: '0.8rem',
    minHeight: 36,
    px: 1.5,
    borderRadius: '8px',
    border: '1px solid var(--mui-palette-border-main)',
    color: 'var(--crm-slate-700)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover': {
        borderColor: 'var(--crm-blue-300)',
        backgroundColor: 'var(--mui-palette-primary-soft)',
        color: 'var(--crm-text-blue-700)',
    },
} as const;

export const destructiveButtonSx = {
    ...outlinedButtonSx,
    '&:hover': {
        color: 'var(--mui-palette-error-main)',
        backgroundColor: 'var(--mui-palette-error-soft)',
        borderColor: 'var(--mui-palette-error-softBorder)',
    },
} as const;

export const primaryButtonSx = {
    textTransform: 'none',
    fontWeight: 700,
    fontSize: '0.82rem',
    minHeight: 36,
    px: 1.8,
    borderRadius: '8px',
    color: '#ffffff',
    boxShadow: 'none',
    background: 'linear-gradient(135deg, var(--crm-fill-blue-700) 0%, var(--crm-fill-blue-600) 100%)',
    '&:hover': {
        background: 'linear-gradient(135deg, var(--crm-fill-blue-800) 0%, var(--crm-fill-blue-700) 100%)',
        boxShadow: '0 4px 14px rgb(var(--crm-accent-rgb) / 0.28)',
    },
    '&.Mui-disabled': { color: '#ffffff', opacity: 0.6 },
} as const;

/** Solid red with white text (deep red in both modes). */
export const dangerButtonSx = {
    ...primaryButtonSx,
    background: 'var(--crm-fill-red-700)',
    '&:hover': { background: 'var(--crm-fill-red-800)', boxShadow: 'none' },
} as const;

export const dialogPaperSx = { borderRadius: '12px', backgroundImage: 'none', m: { xs: 1.5, sm: 4 }, width: { xs: 'calc(100% - 24px)', sm: undefined } } as const;
export const dialogTitleSx = { fontSize: '1rem', fontWeight: 800, color: 'var(--crm-slate-900)', pb: 0.5 } as const;
export const dialogHintSx = { fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' } as const;
