'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { Box, Container } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { ROUTES } from '@/config/constants';
import { RecordApprovalBanner } from '@/components/approvals/RecordApprovalBanner';
import { Navbar } from '@/components/layout/Navbar';
import { PendingPage } from '@/components/layout/PendingPage';
import ProductForm from '@/components/products/ProductForm';
import { RecordWorkspace } from '@/components/common/RecordWorkspace';
import { useProduct } from '@/hooks/queries';
import { ProductUsageCard } from '@/components/products/ProductUsage';

function ProductDetailContent() {
    const params = useParams();
    const id = (params?.id as string) || '';
    const { user, loading } = useAuth();
    // The record itself feeds the related modules sidebar.
    const { data: record, isPending: recordPending } = useProduct(id);
    const recordTitle = record?.productName ?? '';

    useRequireAuth();

    if (loading) return <PendingPage variant="detail" label="Loading product..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <RecordWorkspace entityType="product" entity={record} title={recordTitle} listHref={ROUTES.PRODUCTS}>
                <Navbar />
                <RecordApprovalBanner module="products" entityId={id} page />
                <Container maxWidth="xl" sx={{ pt: 2.5, pb: 1 }}>
                    <ProductForm mode="view" productId={id} />
                    {/* Opportunities carrying this product, under the product details. */}
                    <ProductUsageCard productId={id} usage={record?.usage} loading={recordPending} />
                </Container>
            </RecordWorkspace>
        </Box>
    );
}

export default function ProductDetailPage() {
    return (
        <Suspense fallback={<PendingPage variant="detail" label="Loading product..." />}>
            <ProductDetailContent />
        </Suspense>
    );
}
