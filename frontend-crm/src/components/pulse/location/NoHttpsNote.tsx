import { Alert } from '@mui/material';

/** Why nobody can be located while the CRM is opened over plain http://. */
export const NoHttpsNote = () => (
    <Alert severity="warning" sx={{ borderRadius: '12px', fontSize: '0.82rem', alignItems: 'center' }}>
        The CRM is opened over http:// here, and browsers give their location to https:// addresses only. Nobody who opens it at this address can be located until it has a domain with HTTPS.
    </Alert>
);
