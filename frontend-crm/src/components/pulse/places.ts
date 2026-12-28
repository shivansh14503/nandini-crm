import { CRM_MODULE_LABELS } from '@/types/formConfig.types';

/** What the parts of the CRM are called on the Pulse screens. The parts: backend modules/pulse/pulse.places.ts. */
const NAMES: Readonly<Record<string, string>> = {
    ...CRM_MODULE_LABELS,
    'sub-opportunities': 'Sub-opportunities',
    documents: 'Documents',
    dashboard: 'Dashboard',
    calendar: 'Calendar',
    reports: 'Reports',
    approvals: 'Approvals',
    pulse: 'Pulse',
    admin: 'Admin panel',
    'audit-log': 'Audit Log',
    'email-templates': 'Email Templates',
    'booking-links': 'Booking links',
    search: 'Search',
    profile: 'My Profile',
};

/** Whether a part of the CRM has a name here: any other page is `other`. */
export const isNamedPlace = (module: string): boolean => module in NAMES;

export const placeName = (module: string): string => NAMES[module] ?? 'Elsewhere in the CRM';
