'use client';

import AddIcon from '@mui/icons-material/Add';
import { Box } from '@mui/material';
import { MoreButton } from '@/components/dashboards/kit/Card';
import { dash, tnum } from '@/components/dashboards/kit/dash';
import { plural } from '@/components/dashboards/kit/numbers';
import { useShowAll } from '@/components/dashboards/kit/useShowAll';
import { PulseCard } from '@/components/pulse/kit/PulseCard';
import { RowButton } from '@/components/pulse/kit/RowButton';
import { ROUTES } from '@/config/constants';
import type { NotBought360 } from '@/types/customer360.types';
import { fmtCount } from '@/utils/formats';
import { Aside, listEndSx, listSx, PAD, RecordTitle } from './kit';

const FIRST = 6;
const OFFERED = { quotation: 'Quoted', deal: 'In a deal' } as const;

type Product = NotBought360['products'][number];

/** Where it stands: offered already, or the button to begin. */
function Offer({ product: { category, label, offered }, organizationId, canAdd }: { product: Product; organizationId: string; canAdd: boolean }) {
    if (offered) {
        const word = OFFERED[offered.as];
        return offered.record ? <RecordTitle record={offered.record}>{word}</RecordTitle> : <>{word}</>;
    }
    if (!canAdd) return null;
    return (
        <RowButton Icon={AddIcon} href={`${ROUTES.OPPORTUNITY_NEW}?${new URLSearchParams({ organizationId, productCategory: category })}`} label={`Create an opportunity for ${label}`} tip="Opens a new opportunity for it">
            Create
        </RowButton>
    );
}

/** What similar customers bought and this one didn't: what the next deal could be about. */
export function NotBoughtCard({ organizationId, notBought: { nature, customers, products }, canAdd }: { organizationId: string; notBought: NotBought360; canAdd: boolean }) {
    const [all, showAll] = useShowAll(FIRST);
    const shown = all || products.length <= FIRST + 1 ? products : products.slice(0, FIRST);
    const others = nature === null ? plural(customers, 'customer') : `${fmtCount(customers)} similar`;
    return (
        <PulseCard
            title="Not bought yet"
            aside={
                <Box component="span" data-tip={nature === null ? 'Compared with all customers' : `Compared with customers whose Nature of Business is ${nature}`} sx={{ display: 'flex' }}>
                    <Aside>Bought by, of {others}</Aside>
                </Box>
            }
        >
            <Box component="ul" sx={listSx}>
                {shown.map((product) => (
                    <Box component="li" key={product.category} sx={{ display: 'flex', alignItems: 'center', gap: '14px', minHeight: 54, px: PAD, py: '8px' }}>
                        <Box sx={{ flex: 1, minWidth: 0 }} data-tip={`${fmtCount(product.customers)} of ${others} bought it`}>
                            <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: '0.84rem', lineHeight: 1.5, color: dash.ink, ...tnum }}>
                                <Box component="span" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                                    {product.label}
                                </Box>
                                <Box component="span" sx={{ fontWeight: 600 }}>
                                    {fmtCount(product.customers)}
                                </Box>
                            </Box>
                            <Box aria-hidden sx={{ height: 3, mt: '6px', borderRadius: '2px', backgroundColor: dash.track }}>
                                <Box data-ink sx={{ height: 3, borderRadius: '2px', backgroundColor: dash.accent }} style={{ width: `${(100 * product.customers) / customers}%` }} />
                            </Box>
                        </Box>
                        <Box sx={{ flexShrink: 0, minWidth: 78, display: 'flex', justifyContent: 'center', fontSize: '0.79rem', color: dash.ink2 }}>
                            <Offer product={product} organizationId={organizationId} canAdd={canAdd} />
                        </Box>
                    </Box>
                ))}
            </Box>
            {products.length > shown.length && (
                <Box sx={listEndSx}>
                    <MoreButton onClick={showAll}>Show all {fmtCount(products.length)}</MoreButton>
                </Box>
            )}
        </PulseCard>
    );
}
