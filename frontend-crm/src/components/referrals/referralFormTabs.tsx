'use client';

import React from 'react';
import ConnectWithoutContactOutlinedIcon from '@mui/icons-material/ConnectWithoutContactOutlined';
import type { FormTabDefinition } from '@/components/common/Drawer/types';

/**
 * The referral form's tabs: the one list the form, the record page and the drawer all read. In its own file, so the
 * drawer can name the tabs without bringing the whole form with it (CRM-760).
 */
export const REFERRAL_FORM_TABS: FormTabDefinition[] = [
    {
        id: 'overview',
        label: 'Overview',
        icon: <ConnectWithoutContactOutlinedIcon sx={{ fontSize: 18, color: 'var(--crm-text-blue-600)' }} />,
    },
];
