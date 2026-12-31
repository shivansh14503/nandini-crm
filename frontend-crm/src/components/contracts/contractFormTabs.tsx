'use client';

import React from 'react';
import HistoryEduOutlinedIcon from '@mui/icons-material/HistoryEduOutlined';
import type { FormTabDefinition } from '@/components/common/Drawer/types';

/**
 * The contract form's tabs: the one list the form, the record page and the drawer all read. In its own file, so the
 * drawer can name the tabs without bringing the whole form with it (CRM-760).
 */
export const CONTRACT_FORM_TABS: (FormTabDefinition & { id: 'overview' })[] = [
    {
        id: 'overview',
        label: 'OVERVIEW',
        icon: <HistoryEduOutlinedIcon sx={{ fontSize: 18 }} />,
    },
];
