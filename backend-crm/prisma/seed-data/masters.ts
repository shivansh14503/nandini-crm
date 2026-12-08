/**
 * Reference masters seeded in every environment. Generated from frontend-crm/src/data/mockNatureOfCalls.ts so the
 * backend doesn't depend on the frontend repo at deploy time; edit here (the database is
 * the source of truth once seeded).
 */

export interface NatureOfCallSeed {
    name: string;
    priority: 'High' | 'Medium' | 'Low';
}

export const NATURE_OF_CALLS: NatureOfCallSeed[] = [
    {
        name: 'Excel Import Issue',
        priority: 'Medium'
    },
    {
        name: 'Banking Related Issue',
        priority: 'High'
    },
    {
        name: 'Whatsapp Issue',
        priority: 'Medium'
    },
    {
        name: 'Auto Backup Issue',
        priority: 'Medium'
    },
    {
        name: 'Forex Gain/Loss',
        priority: 'High'
    },
    {
        name: 'Tally IRA',
        priority: 'Medium'
    },
    {
        name: 'Tally Installation',
        priority: 'High'
    },
    {
        name: 'Payroll',
        priority: 'Low'
    },
    {
        name: 'BPM Related Issue',
        priority: 'Low'
    },
    {
        name: 'Tally Release Update',
        priority: 'Low'
    },
    {
        name: 'LAN Problem',
        priority: 'Low'
    },
    {
        name: 'Ledger Master Issue',
        priority: 'Low'
    },
    {
        name: 'Stock Problem',
        priority: 'Low'
    },
    {
        name: 'Cloud Related issue',
        priority: 'High'
    },
    {
        name: 'License Issue',
        priority: 'High'
    },
    {
        name: 'Sync Issue',
        priority: 'High'
    },
    {
        name: 'New Implementation',
        priority: 'Low'
    },
    {
        name: 'Data Problem',
        priority: 'High'
    },
    {
        name: 'Printing Issue',
        priority: 'Medium'
    },
    {
        name: 'Taxation Problem',
        priority: 'Medium'
    },
    {
        name: 'Data Splitting',
        priority: 'Medium'
    },
    {
        name: 'Purchase Issue',
        priority: 'Low'
    },
    {
        name: 'E-Invoicing Issue',
        priority: 'High'
    },
    {
        name: 'TDL Issue',
        priority: 'High'
    },
    {
        name: 'Re-Installation',
        priority: 'Low'
    },
    {
        name: 'E-way Bill Issue',
        priority: 'High'
    },
    {
        name: 'Training',
        priority: 'Low'
    },
    {
        name: 'Remote Access Issue',
        priority: 'High'
    },
    {
        name: 'Item Master Issue',
        priority: 'Low'
    },
    {
        name: 'Feedback Call',
        priority: 'Low'
    },
    {
        name: 'Billing Issue',
        priority: 'Medium'
    },
    {
        name: 'Reporting Issue',
        priority: 'Low'
    },
    {
        name: 'GST Related Issue',
        priority: 'Medium'
    },
    {
        name: 'Security Control',
        priority: 'Low'
    },
    {
        name: 'Test',
        priority: 'Medium'
    }
];
