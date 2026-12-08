import { createSvgIcon } from '@mui/material/utils';

/**
 * The Quotations module icon: MUI's RequestQuote outlined page with a rupee sign (₹) in place of its dollar sign.
 * Use it wherever a quotation is shown with an icon (search, nav, related submodules, drawers, Form Builder).
 */
export const QuotationIcon = createSvgIcon(
    <>
        <path d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8zM6 20V4h7v4h5v12z" />
        <path
            transform="translate(5.4 7.85) scale(0.55)"
            d="M13.66 7c-.56-1.18-1.76-2-3.16-2H6V3h12v2h-3.26c.48.58.84 1.26 1.05 2H18v2h-2.02c-.25 2.8-2.61 5-5.48 5h-.73l6.73 7h-2.77L7 14v-2h3.5c1.76 0 3.22-1.3 3.46-3H6V7z"
        />
    </>,
    'Quotation',
);
