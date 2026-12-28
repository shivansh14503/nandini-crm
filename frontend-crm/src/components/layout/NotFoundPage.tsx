'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import ExploreOffOutlinedIcon from '@mui/icons-material/ExploreOffOutlined';
import { Box, Button, Typography } from '@mui/material';
import { primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { Navbar } from './Navbar';
import { PendingPage } from './PendingPage';

/** An address without a page: says so, and leads back. */
export function NotFoundPage() {
    const router = useRouter();
    const { user, loading } = useAuth();
    useRequireAuth();

    if (loading) return <PendingPage variant="page" label="Loading page..." />;
    if (!user) return null;
    return (
        <Box sx={{ minHeight: '100dvh', backgroundColor: 'var(--mui-palette-background-subtle)', display: 'flex', flexDirection: 'column' }}>
            <Navbar />
            <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', p: { xs: 2, md: 3 } }}>
                <Box sx={{ width: '100%', maxWidth: 480, textAlign: 'center' }}>
                    <Box aria-hidden sx={{ width: 56, height: 56, mx: 'auto', mb: 2, borderRadius: '16px', display: 'grid', placeItems: 'center', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-600)' }}>
                        <ExploreOffOutlinedIcon sx={{ fontSize: 28 }} />
                    </Box>
                    <Typography component="h1" sx={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--mui-palette-text-primary)' }}>
                        There is no page here
                    </Typography>
                    <Typography sx={{ mt: 1, fontSize: '0.875rem', lineHeight: 1.6, color: 'var(--mui-palette-text-secondary)' }}>The address may be mistyped, or the page has moved.</Typography>
                    <Box sx={{ mt: 3, display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 1.25 }}>
                        <Button variant="outlined" onClick={() => router.back()} sx={{ ...secondaryButtonSx, minHeight: 40 }}>
                            Go back
                        </Button>
                        <Button component={Link} href={ROUTES.DASHBOARD} variant="contained" sx={{ ...primaryButtonSx, minHeight: 40 }}>
                            Go to the dashboard
                        </Button>
                    </Box>
                </Box>
            </Box>
        </Box>
    );
}
