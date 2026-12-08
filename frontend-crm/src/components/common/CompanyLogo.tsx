'use client';

import React from 'react';
import { Box } from '@mui/material';
import { APP_CONFIG } from '@/config/constants';
import { useCompanyLogoSrc } from '@/hooks/queries/useCompanySettings';

interface CompanyLogoProps {
    /** Height in px; the width follows the image, up to `maxWidth`. */
    height: number;
    /** Widest the logo may get (a wide logo shrinks to fit). Defaults to a square. */
    maxWidth?: number;
    rounded?: boolean;
}

/**
 * The company logo (Admin › Company Details, ORG-01), or the built-in one while none is uploaded. Used by the app
 * header, the sign-in pages and the public booking / web form pages. Keeps its space while the address loads.
 */
export function CompanyLogo({ height, maxWidth = height, rounded = false }: CompanyLogoProps) {
    const src = useCompanyLogoSrc();
    if (!src) return <Box aria-hidden sx={{ height, width: height, flexShrink: 0 }} />;
    return (
        <Box
            component="img"
            src={src}
            alt={APP_CONFIG.logoAlt}
            sx={{ display: 'block', height, width: 'auto', maxWidth, objectFit: 'contain', flexShrink: 0, borderRadius: rounded ? '6px' : 0 }}
        />
    );
}
