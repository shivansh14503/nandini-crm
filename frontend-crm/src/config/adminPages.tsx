import type React from 'react';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import ManageSearchOutlinedIcon from '@mui/icons-material/ManageSearchOutlined';
import TravelExploreOutlinedIcon from '@mui/icons-material/TravelExploreOutlined';
import BoltOutlinedIcon from '@mui/icons-material/BoltOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import PercentOutlinedIcon from '@mui/icons-material/PercentOutlined';
import DashboardCustomizeOutlinedIcon from '@mui/icons-material/DashboardCustomizeOutlined';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined';
import FormatListNumberedOutlinedIcon from '@mui/icons-material/FormatListNumberedOutlined';
import TranslateOutlinedIcon from '@mui/icons-material/TranslateOutlined';
import ApartmentOutlinedIcon from '@mui/icons-material/ApartmentOutlined';
import MarkEmailReadOutlinedIcon from '@mui/icons-material/MarkEmailReadOutlined';
import DynamicFeedOutlinedIcon from '@mui/icons-material/DynamicFeedOutlined';
import EventBusyOutlinedIcon from '@mui/icons-material/EventBusyOutlined';
import ScheduleOutlinedIcon from '@mui/icons-material/ScheduleOutlined';
import HubOutlinedIcon from '@mui/icons-material/HubOutlined';
import NotificationsActiveOutlinedIcon from '@mui/icons-material/NotificationsActiveOutlined';
import DynamicFormOutlinedIcon from '@mui/icons-material/DynamicFormOutlined';
import AlternateEmailOutlinedIcon from '@mui/icons-material/AlternateEmailOutlined';
import ManageAccountsOutlinedIcon from '@mui/icons-material/ManageAccountsOutlined';
import SecurityOutlinedIcon from '@mui/icons-material/SecurityOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import PasswordOutlinedIcon from '@mui/icons-material/PasswordOutlined';
import DevicesOutlinedIcon from '@mui/icons-material/DevicesOutlined';
import AssignmentIndOutlinedIcon from '@mui/icons-material/AssignmentIndOutlined';
import AltRouteOutlinedIcon from '@mui/icons-material/AltRouteOutlined';
import LocalFireDepartmentOutlinedIcon from '@mui/icons-material/LocalFireDepartmentOutlined';
import MonitorHeartOutlinedIcon from '@mui/icons-material/MonitorHeartOutlined';
import EngineeringOutlinedIcon from '@mui/icons-material/EngineeringOutlined';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import JoinInnerOutlinedIcon from '@mui/icons-material/JoinInnerOutlined';
import FileUploadOutlinedIcon from '@mui/icons-material/FileUploadOutlined';
import ArchiveOutlinedIcon from '@mui/icons-material/ArchiveOutlined';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import ViewColumnOutlinedIcon from '@mui/icons-material/ViewColumnOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import RestoreFromTrashOutlinedIcon from '@mui/icons-material/RestoreFromTrashOutlined';
import SupportAgentOutlinedIcon from '@mui/icons-material/SupportAgentOutlined';
import TimerOutlinedIcon from '@mui/icons-material/TimerOutlined';
import { PulseIcon } from '@/components/pulse/PulseIcon';
import { ROUTES } from '@/config/constants';

/**
 * Admin areas (admin plan F-06, docs/build-plan.md Phase 19): the sections of the admin home. Every admin page belongs
 * to exactly one area, and an area is what a role will be granted on its own (SEC-10), so an HR person can get
 * "Users and security" without "Customization". The keys are stored on roles later: never rename one.
 */
export const ADMIN_AREAS = [
    { key: 'users', title: 'Users and security', description: 'Who can sign in, their roles, teams and what they may see.' },
    { key: 'company', title: 'Company', description: 'Your companies, numbering, formats and working calendar.' },
    { key: 'customization', title: 'Customization', description: 'Forms, dropdowns, drawers, list cards and printable layouts.' },
    { key: 'automation', title: 'Automation', description: 'Rules that rate, route and follow up records for you.' },
    { key: 'sales', title: 'Sales setup', description: 'Quotation, discount, target and product settings.' },
    { key: 'service', title: 'Service setup', description: 'Helpdesk teams, support mailbox and satisfaction surveys.' },
    { key: 'channels', title: 'Channels and integrations', description: 'Email, calendars and the services the CRM connects to.' },
    { key: 'data', title: 'Data', description: 'Data quality and tools that work across modules.' },
    { key: 'monitoring', title: 'Monitoring', description: 'Who changed what, and how the system is running.' },
    { key: 'pulse', title: 'Pulse settings', description: 'What is recorded about people’s activity, and who looked at it.' },
] as const;

export type AdminAreaKey = (typeof ADMIN_AREAS)[number]['key'];

/** A setting or tab inside an admin page that search can open directly ("password", "email queue"). */
export interface AdminSettingLink {
    label: string;
    href: string;
    keywords?: readonly string[];
}

export interface AdminPage {
    /** Stable id (recently opened pages are stored by it). */
    key: string;
    area: AdminAreaKey;
    title: string;
    description: string;
    icon: React.ReactNode;
    href: string;
    highlights: readonly string[];
    /** Extra words search matches on: the old CRM's names for the page and what admins type. */
    keywords?: readonly string[];
    settings?: readonly AdminSettingLink[];
}

/** Every admin page, in display order within its area. Only pages that exist are listed (no "Coming soon" cards). */
export const ADMIN_PAGES: readonly AdminPage[] = [
    // Users and security
    {
        key: 'users',
        area: 'users',
        title: 'Users',
        description: 'Add people and set their role, department, job title and manager. Reset passwords, see who signed in last, and deactivate people who leave.',
        icon: <ManageAccountsOutlinedIcon />,
        href: ROUTES.ADMIN_USERS,
        highlights: ['Add users', 'Roles', 'Reset password', 'Deactivate'],
        keywords: ['user management', 'employees', 'staff', 'password', 'invite', 'manager', 'department', 'leaver', 'reports to', 'bulk add', 'import users'],
    },
    {
        key: 'roles',
        area: 'users',
        title: 'Roles',
        description: 'Create roles and set what each may view, create, edit, delete, export and import in every module, for all records, their group’s or only their own, and which parts of Admin each opens.',
        icon: <AccountTreeOutlinedIcon />,
        href: ROUTES.ADMIN_ROLES,
        highlights: ['Module permissions', 'All, group or own records', 'Admin access by area'],
        keywords: ['permissions', 'access', 'security', 'profiles', 'export permission', 'import permission', 'admin panel', 'admin areas', 'full admin'],
    },
    {
        key: 'security-groups',
        area: 'users',
        title: 'Security Groups',
        description: 'Group people into teams and branches, with sub-groups under a parent. Roles set to Group see the records of everyone in their groups.',
        icon: <GroupsOutlinedIcon />,
        href: ROUTES.ADMIN_SECURITY_GROUPS,
        highlights: ['Teams & branches', 'Sub-groups', 'Members', 'Group record access'],
        keywords: ['teams', 'branches', 'security suite', 'group access'],
    },
    {
        key: 'assignment-rules',
        area: 'users',
        title: 'Assignment rules',
        description: 'Choose who people can assign records to (anyone, people in their security groups, or the people who report to them), and whether user pickers list only their own groups.',
        icon: <AssignmentIndOutlinedIcon />,
        href: ROUTES.ADMIN_ASSIGNMENT_RULES,
        highlights: ['Who can assign to whom', 'My groups', 'My reports', 'User pickers'],
        keywords: ['security settings', 'assign records', 'assigned to', 'reassign', 'owner', 'reports to', 'manager', 'team', 'user picker', 'security suite'],
        settings: [
            { label: 'Who people can assign records to', href: `${ROUTES.ADMIN_ASSIGNMENT_RULES}#assignment-rules-assign-to`, keywords: ['assign to anyone', 'my groups', 'my reports'] },
            { label: 'User pickers', href: `${ROUTES.ADMIN_ASSIGNMENT_RULES}#assignment-rules-pickers`, keywords: ['only my groups', 'user list', 'dropdown of users'] },
        ],
    },
    {
        key: 'password-policy',
        area: 'users',
        title: 'Password & Sign-in',
        description: 'Set what a new password must contain, how many old passwords it can’t repeat, when passwords expire, and how many wrong passwords lock an account.',
        icon: <PasswordOutlinedIcon />,
        href: ROUTES.ADMIN_PASSWORD_POLICY,
        highlights: ['Password rules', 'Remembered passwords', 'Expiry', 'Account lockout'],
        keywords: ['password policy', 'password complexity', 'password history', 'password expiry', 'lockout', 'locked account', 'wrong password', 'sign in', 'login security'],
        settings: [
            { label: 'Password rules', href: `${ROUTES.ADMIN_PASSWORD_POLICY}#password-policy-rules`, keywords: ['minimum length', 'capital letter', 'symbol', 'special character'] },
            { label: 'Password expiry', href: `${ROUTES.ADMIN_PASSWORD_POLICY}#password-policy-history`, keywords: ['expire', 'change every', 'remembered passwords', 'reuse'] },
            { label: 'Account lockout', href: `${ROUTES.ADMIN_PASSWORD_POLICY}#password-policy-lockout`, keywords: ['locked', 'failed attempts', 'wrong passwords'] },
        ],
    },
    {
        key: 'sessions',
        area: 'users',
        title: 'Sessions',
        description: 'See who’s signed in, on which devices and from where, and sign people out. Limit how many devices someone may use at once, and set idle timeouts and the longest session, per role.',
        icon: <DevicesOutlinedIcon />,
        href: ROUTES.ADMIN_SESSIONS,
        highlights: ['Who’s signed in', 'Sign out', 'Concurrent sign-in limit', 'Idle timeout'],
        keywords: ['prevent concurrent login', 'concurrent sessions', 'active sessions', 'logged in users', 'online users', 'force logout', 'session timeout', 'auto logout', 'devices'],
        settings: [
            { label: 'Who’s signed in', href: ROUTES.ADMIN_SESSIONS, keywords: ['online', 'logged in', 'sign out', 'force logout'] },
            { label: 'Session rules', href: `${ROUTES.ADMIN_SESSIONS}?tab=rules`, keywords: ['concurrent login', 'one device', 'idle timeout', 'session length', 'auto logout'] },
        ],
    },
    // Company
    {
        key: 'company-details',
        area: 'company',
        title: 'Company Details',
        description: 'Manage your principal company and branch companies: GST Number, PAN, address and contact details. Quotations are issued from one of them and print its details; the principal company’s state decides IGST or CGST + SGST.',
        icon: <ApartmentOutlinedIcon />,
        href: ROUTES.COMPANY_DETAILS,
        highlights: ['Principal company', 'Branches', 'Company State', 'GST'],
        keywords: ['system settings', 'gst number', 'gstin', 'pan', 'address', 'logo', 'branch', 'igst', 'cgst', 'sgst'],
    },
    {
        key: 'company-formats',
        area: 'company',
        title: 'Company Formats',
        description: 'Pick how dates, times and numbers appear across the CRM, PDFs and emails, and which currencies quotations can be in, with their exchange rates. One setting for everyone.',
        icon: <TranslateOutlinedIcon />,
        href: ROUTES.COMPANY_FORMATS,
        highlights: ['Date', 'Time', 'Number grouping', 'Currencies', 'Exchange rates'],
        keywords: ['locale', 'date format', 'time format', 'number format', 'lakh', 'crore', 'currency format', 'currencies', 'exchange rate', 'forex', 'conversion', 'usd', 'dollar', 'euro', 'frankfurter', 'fixed rate'],
    },
    {
        key: 'document-series',
        area: 'company',
        title: 'Document Series',
        description: 'Control how record numbers are built (e.g. NIPL/L/26-27/1004): a common company prefix, module prefixes, financial year, suffix, digits and starting numbers.',
        icon: <FormatListNumberedOutlinedIcon />,
        href: ROUTES.DOCUMENT_SERIES,
        highlights: ['Company prefix', 'Financial year', 'Suffix', 'Numbering'],
        keywords: ['numbering', 'auto number', 'record number', 'prefix', 'quotation number', 'financial year'],
    },
    {
        key: 'holidays',
        area: 'company',
        title: 'Holidays',
        description: 'Keep the company holiday list: add or edit holidays, import them from a spreadsheet, and switch them on or off. Active holidays show on everyone\'s calendar.',
        icon: <EventBusyOutlinedIcon />,
        href: ROUTES.HOLIDAYS,
        highlights: ['Holiday list', 'Import', 'Year filter', 'On the calendar'],
        keywords: ['calendar', 'leave', 'public holidays', 'non working days'],
    },
    {
        key: 'business-hours',
        area: 'company',
        title: 'Business Hours',
        description: 'Set the company\u2019s opening hours for each day of the week and whether holidays are closed days. Assignment, SLA timers and "business days" rules count time by them.',
        icon: <ScheduleOutlinedIcon />,
        href: ROUTES.ADMIN_BUSINESS_HOURS,
        highlights: ['Opening hours', 'Weekly off', 'Lunch break', 'Holidays closed'],
        keywords: ['working hours', 'office hours', 'shift', 'working days', 'weekly off', 'business days', 'opening hours', 'timings'],
    },
    // Customization
    {
        key: 'form-customization',
        area: 'customization',
        title: 'Form & Dropdown Customization',
        description: 'Manage dropdown options, tailor built-in fields (labels, sections, required and visibility rules) and add custom fields for every CRM module, with a full audit trail of admin changes.',
        icon: <TuneOutlinedIcon />,
        href: ROUTES.FORM_CUSTOMIZATION,
        highlights: ['Dropdowns', 'Built-in fields', 'Custom fields', 'Drawer layout'],
        keywords: ['studio', 'form builder', 'fields', 'custom fields', 'layouts', 'dropdown editor', 'picklist', 'options', 'labels', 'sections', 'required', 'convert lead'],
        settings: [
            { label: 'Dropdowns', href: ROUTES.FORM_CUSTOMIZATION_FOR('leads', 'dropdowns'), keywords: ['dropdown manager', 'picklist', 'options'] },
            { label: 'Form fields and sections', href: ROUTES.FORM_CUSTOMIZATION_FOR('leads', 'fields'), keywords: ['custom fields', 'layout'] },
            { label: 'Drawer layout', href: ROUTES.FORM_CUSTOMIZATION_FOR('leads', 'drawer'), keywords: ['side drawer', 'record view', 'detail view'] },
        ],
    },
    {
        key: 'list-scorecards',
        area: 'customization',
        title: 'List Scorecards',
        description: 'Choose which lists show summary cards above their records, the dropdown each list counts by, the order and colors of its cards and what they total, with a live preview over real records.',
        icon: <DashboardCustomizeOutlinedIcon />,
        href: ROUTES.LIST_SCORECARDS,
        highlights: ['On / off per list', 'Card order', 'Colors', 'Totals'],
        keywords: ['summary cards', 'kpi', 'list view', 'counts'],
    },
    {
        key: 'pdf-templates',
        area: 'customization',
        title: 'PDF Templates',
        description: 'Design the printable layouts used for quotations: page size and margins, which fields and line-item columns appear, company branding, with a live preview against real records. Pick which issuing companies print with each template.',
        icon: <PictureAsPdfOutlinedIcon />,
        href: ROUTES.PDF_TEMPLATES,
        highlights: ['Templates', 'Field visibility', 'Live preview', 'Branding'],
        keywords: ['pdf', 'print', 'quotation layout', 'letterhead', 'branding', 'issuing company', 'company template'],
    },
    {
        key: 'record-pickers',
        area: 'customization',
        title: 'Record Pickers',
        description: 'What the Select Organization, Contact, Opportunity, Referral and Product Catalog popups of the forms show: the user’s recently viewed records when they open, and how many top matches a search shows.',
        icon: <ManageSearchOutlinedIcon />,
        href: ROUTES.ADMIN_RECORD_PICKERS,
        highlights: ['Recently viewed', 'Records shown', 'Top matches'],
        keywords: ['lookup', 'picker', 'popup', 'select organization', 'select contact', 'product catalog', 'recently viewed', 'recent records', 'search results', 'top results'],
    },
    {
        key: 'global-search',
        area: 'customization',
        title: 'Global Search',
        description: 'What the search box at the top of every page can find: which modules and in what order, the fields users can search each module by (every searchable field of its form, custom fields too, each on or off), how many suggestions each module shows and what a result shows as its title and subtitle.',
        icon: <TravelExploreOutlinedIcon />,
        href: ROUTES.ADMIN_GLOBAL_SEARCH,
        highlights: ['Modules searched', 'Fields users can search by', 'Custom fields', 'Suggestions per module'],
        keywords: ['search', 'search box', 'global search', 'top bar search', 'quick search', 'searchable fields', 'search fields', 'search by', 'search results', 'suggestions', 'find records'],
    },
    // Automation
    {
        key: 'auto-assignment',
        area: 'automation',
        title: 'Auto-assignment',
        description: 'Rules that pick the owner of a new lead or ticket left with nobody assigned: by its fields, one person, taking turns or fewest open records, skipping people who are away. A ticket rule can also send the ticket to a helpdesk team’s queue. Test a rule on a record and see why each one went where it did.',
        icon: <AltRouteOutlinedIcon />,
        href: ROUTES.ADMIN_AUTO_ASSIGNMENT,
        highlights: ['Lead and ticket rules', 'Round robin', 'Helpdesk team queue', 'Fallback owner', 'Run log'],
        keywords: ['assignment rules', 'lead routing', 'lead distribution', 'ticket routing', 'ticket assignment', 'team queue', 'round robin', 'auto assign', 'territory', 'owner', 'why was this assigned', 'rule run log'],
    },
    {
        key: 'workflows',
        area: 'automation',
        title: 'Workflows',
        description: 'Rules that act on their own when a record is created or changed, or when one of its dates comes up: set a field, change the owner, create a follow-up, email the customer, alert people or call another system. Test a rule on a record and see what each run did.',
        icon: <BoltOutlinedIcon />,
        href: ROUTES.ADMIN_WORKFLOWS,
        highlights: ['When / If / Then rules', 'Date reminders', 'Emails and alerts', 'Run log'],
        keywords: ['workflow', 'workflow rules', 'automation', 'trigger', 'field update', 'auto email', 'alert', 'webhook', 'follow-up', 'reminder', 'process builder'],
    },
    {
        key: 'approvals',
        area: 'automation',
        title: 'Approvals',
        description: 'Records that must be approved before they go further, such as a quotation with a large discount: which records need approval, the steps and who approves each, reminders and escalation. A record goes for approval only when someone sends it, and is locked while its request waits.',
        icon: <FactCheckOutlinedIcon />,
        href: ROUTES.ADMIN_APPROVALS,
        highlights: ['Approval steps', 'Manager, people, roles or groups', 'Reminders and escalation', 'Request list'],
        keywords: ['approval', 'approval process', 'approve', 'reject', 'discount approval', 'quotation approval', 'sign-off', 'escalation', 'recall', 'manager approval'],
    },
    {
        key: 'rating-rules',
        area: 'automation',
        title: 'Rating & Response Rules',
        description: 'How a lead’s Rating (Hot, Warm, Cold) is worked out from its Customer Response and Status, which Customer Responses each opportunity Sales Stage offers, and how many days before a contract’s End Date its renewal reminder falls.',
        icon: <LocalFireDepartmentOutlinedIcon />,
        href: ROUTES.RATING_RULES_FOR('leads'),
        highlights: ['Lead rating', 'Hot / Warm / Cold', 'Response rules'],
        keywords: ['lead scoring', 'rating rules', 'response rules', 'customer response', 'sales stage', 'renewal rules'],
        settings: [
            { label: 'Lead rating rules', href: ROUTES.RATING_RULES_FOR('leads'), keywords: ['hot', 'warm', 'cold'] },
            { label: 'Opportunity response rules', href: ROUTES.RATING_RULES_FOR('opportunities'), keywords: ['customer response', 'sales stage'] },
            { label: 'Contract renewal rules', href: ROUTES.RATING_RULES_FOR('contracts'), keywords: ['renewal reminder', 'days before end date'] },
        ],
    },
    {
        key: 'discount-policy',
        area: 'sales',
        title: 'Discount policy',
        description: 'When an opportunity’s discounts need approval: the permissible discount of products without one of their own, whether each product and the combined benefit of the deal are checked, and whether Commission and Lump Sum Discount count.',
        icon: <PercentOutlinedIcon />,
        href: ROUTES.ADMIN_DISCOUNT_POLICY,
        highlights: ['Default permissible discount', 'Individual product discount', 'Combined opportunity benefit'],
        keywords: ['discount', 'discount limit', 'maximum discount', 'permissible discount', 'exempted', 'combined benefit', 'commission', 'lump sum', 'price approval', 'manager approval'],
    },
    // Service setup
    {
        key: 'helpdesk-teams',
        area: 'service',
        title: 'Helpdesk Teams',
        description: 'The teams a ticket can wait with before a person takes it. Each team is a Security Group with a Team Lead and a Team Email; members see the tickets waiting in their team’s queue.',
        icon: <SupportAgentOutlinedIcon />,
        href: ROUTES.ADMIN_HELPDESK_TEAMS,
        highlights: ['Team queues', 'Team Lead', 'Team Email', 'Unassigned in my teams'],
        keywords: ['helpdesk', 'help desk', 'support team', 'team queue', 'queue', 'team lead', 'support email', 'unassigned tickets', 'ticket team'],
    },
    {
        key: 'sla-policies',
        area: 'service',
        title: 'SLA Policies',
        description: 'First response and resolution times for tickets, in business hours: which tickets each policy covers, the statuses that pause the clock, warnings at 75% and what happens on a breach.',
        icon: <TimerOutlinedIcon />,
        href: ROUTES.ADMIN_SLA_POLICIES,
        highlights: ['Response and resolution times', 'Pause statuses', '75% warnings', 'Breach escalation'],
        keywords: ['sla', 'service level', 'response time', 'resolution time', 'escalation', 'breach', 'ticket timer', 'due time', 'support targets'],
    },
    // Channels and integrations
    {
        key: 'email',
        area: 'channels',
        title: 'Email',
        description: 'Send company email through Google Workspace (Gmail API) or SMTP, edit the wording of invite and password emails with merge fields, and follow every email in the queue, retrying failed ones.',
        icon: <AlternateEmailOutlinedIcon />,
        href: ROUTES.ADMIN_EMAIL,
        highlights: ['Outbound Email', 'Templates', 'Email Queue', 'Retry'],
        keywords: ['smtp', 'gmail', 'mail', 'outbound email', 'email settings'],
        settings: [
            { label: 'Outbound email', href: `${ROUTES.ADMIN_EMAIL}?tab=outbound`, keywords: ['smtp', 'gmail', 'sender', 'reply to', 'daily limit'] },
            { label: 'Email templates', href: `${ROUTES.ADMIN_EMAIL}?tab=templates`, keywords: ['invite email', 'password reset email', 'merge fields'] },
            { label: 'Email queue', href: `${ROUTES.ADMIN_EMAIL}?tab=queue`, keywords: ['failed emails', 'retry', 'sent emails'] },
        ],
    },
    {
        key: 'notifications',
        area: 'channels',
        title: 'Notifications',
        description: 'Every notification the CRM sends, who gets it, and per type: an email copy, a browser notification, whether people may turn it off, and who else to notify (their manager, chosen roles).',
        icon: <NotificationsActiveOutlinedIcon />,
        href: ROUTES.ADMIN_NOTIFICATIONS,
        highlights: ['Notification types', 'Email', 'Browser notifications', 'Also notify'],
        keywords: ['notifications', 'bell', 'alerts', 'push', 'browser notifications', 'web push', 'desktop notifications', 'notification email', 'manager', 'escalation', 'who gets', 'recipients'],
    },
    {
        key: 'integrations',
        area: 'channels',
        title: 'Integrations',
        description: 'Every outside service the CRM connects to (Google Workspace, Microsoft 365, QuickEmailVerification, IndiaMART, and soon WhatsApp, SMS, telephony) with its health, last run, last error and usage; calendar sync set-up and who is connected.',
        icon: <HubOutlinedIcon />,
        href: ROUTES.ADMIN_INTEGRATIONS,
        highlights: ['All integrations', 'Google', 'Microsoft 365', 'Who is connected'],
        keywords: ['api integrations', 'connectors', 'integrations hub', 'google workspace', 'microsoft', 'outlook', 'zoom', 'teams', 'meet', 'calendar sync', 'service account', 'quickemailverification', 'email verification key', 'api key', 'indiamart', 'whatsapp', 'sms', 'telephony', 'health'],
        settings: [
            { label: 'Calendar & email', href: `${ROUTES.ADMIN_INTEGRATIONS}?tab=calendar`, keywords: ['google', 'microsoft', 'company domains', 'sync types', 'email logging', 'booking links'] },
            { label: 'People and calendars', href: `${ROUTES.ADMIN_INTEGRATIONS}?tab=people`, keywords: ['who is connected', 'calendar problems'] },
            { label: 'QuickEmailVerification key', href: ROUTES.ADMIN_INTEGRATIONS, keywords: ['qev', 'mailbox check', 'credits'] },
            { label: 'IndiaMART', href: ROUTES.ADMIN_INTEGRATIONS, keywords: ['indiamart enquiries', 'buy leads', 'pull api key', 'run log'] },
        ],
    },
    {
        key: 'web-forms',
        area: 'channels',
        title: 'Web Forms',
        description: 'Forms built from lead fields that people fill on your website: a hosted page and an embed code, spam protection, UTM capture, a consent tick box and a thank-you email. Each submission becomes a lead (or a note on a matching record), and the submissions log shows where each went.',
        icon: <DynamicFormOutlinedIcon />,
        href: ROUTES.ADMIN_WEB_FORMS,
        highlights: ['Web-to-lead', 'Embed code', 'UTM capture', 'Submissions log'],
        keywords: ['web to lead', 'contact form', 'website form', 'enquiry form', 'lead capture', 'embed', 'iframe', 'utm', 'consent', 'thank you email', 'submissions', 'honeypot', 'spam'],
    },
    // Data
    {
        key: 'email-validation',
        area: 'data',
        title: 'Email Validation',
        description: 'See every saved email address with its check result, re-check the ones you pick in bulk, and decide what happens to risky or invalid addresses.',
        icon: <MarkEmailReadOutlinedIcon />,
        href: ROUTES.EMAIL_VALIDATION,
        highlights: ['Bulk check', 'Risky / invalid', 'Mark valid', 'History'],
        keywords: ['email verification', 'invalid email', 'data quality'],
    },
    {
        key: 'mass-update',
        area: 'data',
        title: 'Mass Update',
        description: 'Change the owner of, set a field on, or delete many records at once, picked by filter.',
        icon: <DynamicFeedOutlinedIcon />,
        href: ROUTES.ADMIN_MASS_UPDATE,
        highlights: ['Change owner', 'Set a field', 'Delete', 'History'],
        keywords: ['transfer', 'reassign', 'leaver', 'bulk update', 'bulk delete', 'mass delete', 'mass update', 'mass transfer', 'owner', 'assigned to'],
    },
    {
        key: 'duplicate-rules',
        area: 'data',
        title: 'Duplicate Rules',
        description:
            'Decide what counts as a duplicate in each module and whether a match blocks the save, warns with a link to the existing record, or is only shown while typing.',
        icon: <ContentCopyOutlinedIcon />,
        href: ROUTES.ADMIN_DUPLICATE_RULES,
        highlights: ['Block / Warn / Allow', 'Mobile, email, GST Number', 'Test a value'],
        keywords: ['duplicates', 'dedupe', 'matching', 'gst number', 'gstin', 'mobile', 'email', 'data quality'],
    },
    {
        key: 'duplicates',
        area: 'data',
        title: 'Duplicates',
        description:
            'Find leads, contacts and organizations that share a mobile number, email, GST Number, PAN or company name, merge the ones that are the same (undo any time), and mark the ones that are not duplicates.',
        icon: <JoinInnerOutlinedIcon />,
        href: ROUTES.ADMIN_DUPLICATES,
        highlights: ['Find groups', 'Merge', 'Not duplicates', 'Undo'],
        keywords: ['duplicates', 'dedupe', 'find duplicates', 'duplicate finder', 'not duplicates', 'dismissed', 'merge', 'merge records', 'undo merge', 'merge history', 'data quality'],
    },
    {
        key: 'import-history',
        area: 'data',
        title: 'Import History',
        description: 'Every bulk import from a spreadsheet: who imported which file into which module, what it added, skipped or failed and why, with the column mapping it used.',
        icon: <FileUploadOutlinedIcon />,
        href: ROUTES.ADMIN_IMPORT_HISTORY,
        // "Undo an import" (highlight) and undo / rollback (keywords) join with the undo (DAT-04 PR D).
        highlights: ['Who imported what', 'Rows not imported', 'Column mapping'],
        keywords: ['import', 'upload', 'history', 'import history', 'bulk import', 'spreadsheet', 'excel', 'csv'],
    },
    {
        key: 'export-history',
        area: 'data',
        title: 'Export History',
        description: 'Every export from a list: who exported how many rows of which module and when, and which exports were cut short by a role’s export limit.',
        icon: <FileDownloadOutlinedIcon />,
        href: ROUTES.ADMIN_EXPORT_HISTORY,
        highlights: ['Who exported what', 'Rows per export', 'Export limits'],
        keywords: ['export', 'download', 'history', 'export history', 'csv', 'excel', 'export limit', 'data leak'],
    },
    {
        key: 'export-fields',
        area: 'data',
        title: 'Export Fields',
        description: 'Which form fields a list’s Export writes to the CSV or Excel file, and in which order: named field sets per module, one of them the default.',
        icon: <ViewColumnOutlinedIcon />,
        href: ROUTES.ADMIN_EXPORT_FIELDS,
        highlights: ['Field sets per module', 'Column order', 'Default set'],
        keywords: ['export', 'fields', 'columns', 'field set', 'csv', 'excel', 'download', 'export fields'],
    },
    {
        key: 'file-export',
        area: 'data',
        title: 'File Export',
        description: 'Download the files uploaded to opportunities and development projects as one password-protected ZIP, with an index of every file. Each export is recorded in Export History.',
        icon: <ArchiveOutlinedIcon />,
        href: ROUTES.ADMIN_FILE_EXPORT,
        highlights: ['Password-protected ZIP', 'Pick modules and dates', 'Recorded in Export History'],
        keywords: ['files', 'file export', 'zip', 'download all files', 'attachments', 'documents', 'backup files', 'export files', 'password'],
    },
    {
        key: 'recycle-bin',
        area: 'data',
        title: 'Recycle Bin',
        description: 'Deleted records of every module, who deleted them and when: restore them, and choose how long the bin keeps them before they are deleted for good.',
        icon: <RestoreFromTrashOutlinedIcon />,
        href: ROUTES.ADMIN_RECYCLE_BIN,
        highlights: ['Restore deleted records', 'Who deleted what', 'Keep for N days'],
        keywords: ['recycle bin', 'trash', 'deleted', 'restore', 'undelete', 'purge', 'bin'],
    },
    // Monitoring
    {
        key: 'audit-log',
        area: 'monitoring',
        title: 'System Audit & Security',
        description: 'Search every change made in the CRM, by whom, when, from which screen and IP, with before / after values. Review failed sign-ins, refused access and security alerts.',
        icon: <SecurityOutlinedIcon />,
        href: ROUTES.AUDIT_LOG,
        highlights: ['Audit log', 'Before / after', 'Security events', 'Security alerts'],
        keywords: ['audit', 'history', 'change log', 'failed sign in', 'login history', 'security events', 'security alerts', 'alert rules'],
        settings: [
            { label: 'Security alerts', href: `${ROUTES.AUDIT_LOG}?tab=alerts`, keywords: ['alerts', 'suspicious', 'mass delete', 'large export', 'admin granted'] },
        ],
    },
    {
        key: 'system-health',
        area: 'monitoring',
        title: 'System Health',
        description: 'Whether the API, database, Redis, PDF browser, mail and workers are working, versions and database migrations, what is set up wrong, Clear caches and a diagnostic bundle; how full the database is against its size limit, and when the last backups ran.',
        icon: <MonitorHeartOutlinedIcon />,
        href: ROUTES.ADMIN_SYSTEM_HEALTH,
        highlights: ['Diagnostics', 'Clear caches', 'Database size', 'Last backup'],
        keywords: ['health', 'status', 'diagnostics', 'version', 'migrations', 'cache', 'storage', 'disk', 'database size', 'size limit', 'express', 'backup', 'restore', 'msdb', 'audit log size'],
        settings: [
            { label: 'Diagnostics', href: `${ROUTES.ADMIN_SYSTEM_HEALTH}?tab=diagnostics`, keywords: ['diagnostics', 'status', 'redis', 'database', 'chromium', 'pdf', 'mail', 'workers', 'virus', 'scanner', 'clamav', 'version', 'migrations', 'readiness', 'clear caches', 'diagnostic bundle', 'support'] },
            { label: 'Backup status', href: `${ROUTES.ADMIN_SYSTEM_HEALTH}?tab=backups`, keywords: ['backup', 'restore drill', 'last backup', 'msdb'] },
            { label: 'Database size', href: `${ROUTES.ADMIN_SYSTEM_HEALTH}?tab=storage`, keywords: ['storage', 'disk', 'database size', 'biggest tables', 'audit log size'] },
        ],
    },
    {
        key: 'jobs',
        area: 'monitoring',
        title: 'Jobs Monitor',
        description: 'Background queues (imports, emails, reminders, automation, calendar sync) with what is waiting, running and failed, the worker processes and Retry for failed jobs; and when the morning summary, reminder checks, calendar sync and night jobs run.',
        icon: <EngineeringOutlinedIcon />,
        href: ROUTES.ADMIN_JOBS,
        highlights: ['Queues', 'Failed jobs', 'Schedules', 'Workers'],
        keywords: ['jobs', 'queue', 'background', 'worker', 'scheduler', 'bullmq', 'redis', 'failed jobs', 'retry', 'pause'],
        settings: [
            { label: 'Job schedules', href: `${ROUTES.ADMIN_JOBS}?tab=schedules`, keywords: ['schedule', 'morning summary', 'reminder checks', 'calendar sync hours', 'night jobs', 'cron', 'timing'] },
        ],
    },
    // Pulse
    {
        key: 'pulse-settings',
        area: 'pulse',
        title: 'Settings',
        description: 'Switch recording on or off, choose what is recorded and for how long it is kept, write the notice staff accept first, and say when somebody needs attention.',
        icon: <PulseIcon />,
        href: ROUTES.PULSE_SETTINGS,
        highlights: ['Record activity', 'Notice to staff', 'Needs attention', 'Daily summary'],
        keywords: ['pulse', 'user activity', 'employee activity', 'active time', 'idle time', 'monitoring', 'productivity', 'time spent', 'privacy', 'keep history'],
    },
    {
        key: 'pulse-views',
        area: 'pulse',
        title: 'View log',
        description: 'Who looked at whose activity in Pulse, and when: every day opened, every team screen and every export.',
        icon: <VisibilityOutlinedIcon />,
        href: ROUTES.PULSE_VIEWS,
        highlights: ['Who looked', 'Whose day', 'Exports'],
        keywords: ['pulse', 'who viewed', 'access log', 'privacy', 'user activity', 'employee activity'],
    },
];

/** One search hit: a page, or a setting inside it. */
export interface AdminSearchResult {
    page: AdminPage;
    setting?: AdminSettingLink;
    href: string;
}

const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Every word of the query starts a word somewhere in the text ("pass res" finds "Reset password"). */
function matches(query: string, haystack: readonly string[]): boolean {
    const words = normalize(query).split(' ').filter(Boolean);
    if (words.length === 0) return false;
    const textWords = normalize(haystack.join(' ')).split(' ');
    return words.every((w) => textWords.some((t) => t.startsWith(w)));
}

/**
 * Admin pages and settings matching the query, best first: pages whose title matches, then other matching pages, then
 * settings inside pages (only when the page itself is not already listed). Pure.
 */
export function searchAdminPages(query: string, pages: readonly AdminPage[] = ADMIN_PAGES): AdminSearchResult[] {
    if (!normalize(query)) return [];
    const titleHits: AdminSearchResult[] = [];
    const pageHits: AdminSearchResult[] = [];
    const settingHits: AdminSearchResult[] = [];
    const areaTitle = (area: AdminAreaKey) => ADMIN_AREAS.find((a) => a.key === area)?.title ?? '';
    for (const page of pages) {
        if (matches(query, [page.title])) titleHits.push({ page, href: page.href });
        else if (matches(query, [page.title, page.description, areaTitle(page.area), ...page.highlights, ...(page.keywords ?? [])])) {
            pageHits.push({ page, href: page.href });
        }
        for (const setting of page.settings ?? []) {
            if (matches(query, [setting.label, ...(setting.keywords ?? [])])) settingHits.push({ page, setting, href: setting.href });
        }
    }
    const listed = new Set([...titleHits, ...pageHits].map((r) => r.page.key));
    // A setting is still worth showing under a listed page when its own label matches (it opens the right tab).
    const settings = settingHits.filter((r) => !listed.has(r.page.key) || matches(query, [r.setting!.label]));
    return [...titleHits, ...pageHits, ...settings];
}

/** The admin pages of the areas a role holds (SEC-10), in display order: what the admin home, its search and recent pages show. Pure. */
export function adminPagesForAreas(areas: readonly AdminAreaKey[], pages: readonly AdminPage[] = ADMIN_PAGES): AdminPage[] {
    return pages.filter((page) => areas.includes(page.area));
}

/** The admin page a path belongs to (the longest matching href wins), for "Recently opened". Pure. */
export function adminPageForPath(pathname: string, pages: readonly AdminPage[] = ADMIN_PAGES): AdminPage | undefined {
    let best: AdminPage | undefined;
    for (const page of pages) {
        const base = page.href.split('?')[0];
        if ((pathname === base || pathname.startsWith(`${base}/`)) && (!best || base.length > best.href.split('?')[0].length)) best = page;
    }
    // Rating & Response Rules shares the Form Customization path: a visit there counts as Form Customization.
    return best && best.key === 'rating-rules' ? pages.find((p) => p.key === 'form-customization') ?? best : best;
}
