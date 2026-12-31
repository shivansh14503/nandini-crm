'use client';

import React from 'react';
import AccountBalanceOutlinedIcon from '@mui/icons-material/AccountBalanceOutlined';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import type { FormTabDefinition } from '@/components/common/Drawer/types';

export type OrganizationFormTabKey = 'overview' | 'address' | 'tax_bank';

/**
 * The organization form's tabs: the one list the form, the record page and the drawer all read. In its own file, so the
 * drawer can name the tabs without bringing the whole form with it (CRM-760).
 */
export const ORGANIZATION_FORM_TABS: (FormTabDefinition & { id: OrganizationFormTabKey })[] = [
    {
        id: 'overview',
        label: 'Overview',
        icon: <ArticleOutlinedIcon sx={{ fontSize: 18 }} />,
    },
    {
        id: 'address',
        label: 'Address Information',
        icon: <PlaceOutlinedIcon sx={{ fontSize: 18 }} />,
    },
    {
        id: 'tax_bank',
        label: 'Tax & Bank Details',
        icon: <AccountBalanceOutlinedIcon sx={{ fontSize: 18 }} />,
    },
];
