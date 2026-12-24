import React from 'react';
import { Alert } from '@mui/material';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';

/** Why an opportunity with a sub-opportunity can't be edited by this role (CRM-694; the API answers 403 PARENT_LOCKED). */
export const PARENT_LOCKED_MESSAGE =
    "This opportunity has a sub-opportunity, so your role can't edit it any more. An admin decides who can in Admin › Roles (Edit after sub-opportunity).";

/** The lock note on the opportunity's drawer, record page and edit form (`usePermissions().parentLocked`). */
export function ParentLockedNotice() {
    return (
        <Alert severity="info" icon={<LockOutlinedIcon sx={{ fontSize: 20 }} />} sx={{ mb: 2, borderRadius: '10px', overflowWrap: 'anywhere' }}>
            {PARENT_LOCKED_MESSAGE}
        </Alert>
    );
}
