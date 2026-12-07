'use client';

import { Box, Typography } from '@mui/material';

/**
 * What an opportunity still needs before Create Quote (CRM-279), as the drawer's red Create Quote tooltip and the
 * Create Quote page's warning show it. `missing` comes from useOpportunityQuoteReadiness.
 */
export function QuoteReadinessList({ missing }: { missing: readonly string[] }) {
    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography component="div" sx={{ fontSize: 'inherit', fontWeight: 700, mb: 0.5 }}>
                To create a quotation:
            </Typography>
            <Box component="ul" sx={{ m: 0, pl: 2.25, overflowWrap: 'anywhere' }}>
                {missing.map((item) => (
                    <li key={item}>{item}</li>
                ))}
            </Box>
        </Box>
    );
}

/** The same list as one line, for a toast. */
export function quoteReadinessMessage(missing: readonly string[]): string {
    return `To create a quotation: ${missing.join('; ')}.`;
}
