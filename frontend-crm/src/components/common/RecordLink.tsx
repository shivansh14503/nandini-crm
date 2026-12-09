'use client';

import React from 'react';
import Link from 'next/link';
import { Typography, type SxProps, type Theme } from '@mui/material';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';

export interface RecordLinkProps {
    /** Full-page URL of the record; used for right-click / middle-click / Ctrl or Cmd + click. */
    href: string;
    /**
     * Called on a plain left click instead of navigating (e.g. opens the side drawer). When omitted, a plain left
     * click doesn't navigate either: it bubbles up to the table row so the row's own click behaviour is kept
     * (used for linked-record fields such as a contact's organization).
     */
    onOpen?: () => void;
    /**
     * Every click opens `href` in a new tab (a linked-record field with the Form Builder's "Open linked record in new
     * tab" switch on, CRM-380); the row and the page stay as they are. Shows a small new-tab icon after the text.
     */
    newTab?: boolean;
    children: React.ReactNode;
    sx?: SxProps<Theme>;
}

/**
 * A real anchor for a record field. Plain left-click opens the side drawer (or falls through to the row);
 * modifier clicks, middle-click and the context menu go to the browser so the full page can open in a new tab.
 * With `newTab`, every click opens the page in a new tab.
 */
export function RecordLink({ href, onOpen, newTab = false, children, sx }: RecordLinkProps) {
    const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
        if (newTab) {
            // The browser opens the new tab (target="_blank"); the table row or drawer must not also react.
            e.stopPropagation();
            return;
        }
        const isModified = e.ctrlKey || e.metaKey || e.shiftKey || e.altKey;
        if (e.button !== 0 || isModified) {
            // Let the browser open the href (new tab / window); the row must not also react.
            e.stopPropagation();
            return;
        }
        e.preventDefault();
        if (onOpen) {
            e.stopPropagation();
            onOpen();
        }
    };

    return (
        <Typography
            component={Link}
            href={href}
            {...(newTab ? { target: '_blank', rel: 'noopener noreferrer', title: 'Opens in a new tab' } : {})}
            onClick={handleClick}
            sx={[
                {
                    color: 'var(--crm-text-blue-700)',
                    textDecoration: 'none',
                    cursor: 'pointer',
                    // Above a table row's hidden link (DataTable), whose cell content otherwise lets the pointer through.
                    pointerEvents: 'auto',
                    transition: 'color 0.15s ease',
                    '&:hover': {
                        color: 'var(--crm-text-blue-600)',
                        textDecoration: 'underline',
                    },
                },
                ...(Array.isArray(sx) ? sx : [sx]),
            ]}
        >
            {children}
            {newTab && <OpenInNewIcon aria-hidden sx={{ fontSize: '0.85em', ml: 0.4, verticalAlign: '-0.1em', opacity: 0.75 }} />}
        </Typography>
    );
}
