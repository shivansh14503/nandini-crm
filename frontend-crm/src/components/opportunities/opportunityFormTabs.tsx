'use client';

import React from 'react';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import type { FormTabDefinition } from '@/components/common/Drawer/types';

export type OpportunityTabKey = 'basic' | 'line_items';

/**
 * The opportunity form's tabs: the one list the form, the record page and the drawer all read. In its own file, so the
 * drawer can name the tabs without bringing the whole form with it (CRM-760).
 */
export const OPPORTUNITY_FORM_TABS: (FormTabDefinition & { id: OpportunityTabKey })[] = [
    {
        id: 'basic',
        label: 'BASIC',
        icon: <ArticleOutlinedIcon sx={{ fontSize: 18 }} />,
    },
    {
        id: 'line_items',
        label: 'Line Items',
        icon: <ReceiptLongOutlinedIcon sx={{ fontSize: 18 }} />,
    },
];
