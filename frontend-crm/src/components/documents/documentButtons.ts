/** The buttons of a document's drawer and page. */
export const outlinedButtonSx = {
    minHeight: 36,
    px: 1.8,
    textTransform: 'none',
    fontWeight: 600,
    fontSize: '0.8rem',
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

export const primaryButtonSx = {
    minHeight: 36,
    px: 1.8,
    textTransform: 'none',
    fontWeight: 700,
    fontSize: '0.8rem',
    borderRadius: '8px',
    color: '#ffffff',
    background: 'linear-gradient(135deg, var(--crm-fill-blue-700) 0%, var(--crm-fill-blue-600) 100%)',
    boxShadow: '0 4px 14px rgb(var(--crm-accent-rgb) / 0.28)',
    '&:hover': {
        background: 'linear-gradient(135deg, var(--crm-fill-blue-800) 0%, var(--crm-fill-blue-700) 100%)',
    },
} as const;

export const deleteButtonSx = {
    ...outlinedButtonSx,
    '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
} as const;
