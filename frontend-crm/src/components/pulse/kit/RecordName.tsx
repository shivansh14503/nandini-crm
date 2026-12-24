import Link from 'next/link';
import { Box } from '@mui/material';
import { ellipsis, focusRing } from '@/components/dashboards/kit/dash';
import { recordHref } from '@/components/settings/audit-log/auditLogUi';
import type { PulseRecord } from '@/types/pulseScreens.types';
import { placeName } from '../places';

/** A record by its name, linked to its page; only its module when the viewer may not open it. */
export function RecordName({ record }: { record: PulseRecord }) {
    const href = record.id && recordHref(record.module, record.id);
    if (!record.name || !href) return <span>{record.name ?? placeName(record.module)}</span>;
    return (
        <Box
            component={Link}
            href={href}
            sx={{ ...ellipsis, fontWeight: 500, borderRadius: '4px', color: 'var(--crm-text-blue-700)', textDecoration: 'none', '&:hover': { color: 'var(--crm-text-blue-600)', textDecoration: 'underline' }, ...focusRing }}
        >
            {record.name}
        </Box>
    );
}
