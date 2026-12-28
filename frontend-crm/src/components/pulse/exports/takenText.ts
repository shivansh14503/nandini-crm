import type { SvgIconComponent } from '@mui/icons-material';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import type { PulseTakenKind, PulseTakenThing } from '@/types/pulseScreens.types';
import { isNamedPlace, placeName } from '../places';

/** What the Pulse screens call what was taken out of the CRM. */

export interface TakenLook {
    key: PulseTakenKind;
    /** Many of them. */
    label: string;
    /** One, and several, in a sentence. */
    one: string;
    many: string;
    Icon: SvgIconComponent;
    tip: string;
}

export const TAKEN_KINDS: readonly TakenLook[] = [
    { key: 'export', label: 'Exports', one: 'export', many: 'exports', Icon: FileDownloadOutlinedIcon, tip: 'Lists and reports saved as a file' },
    { key: 'pdf', label: 'PDFs', one: 'PDF', many: 'PDFs', Icon: PictureAsPdfOutlinedIcon, tip: 'PDFs of records that were opened, downloaded, printed or emailed' },
    { key: 'print', label: 'Prints', one: 'print', many: 'prints', Icon: PrintOutlinedIcon, tip: 'Pages the browser’s Print window was opened on' },
];

/** `Leads list`, `Won this month, Leads report`, `Quotations PDF, Classic` (its template), `Leads page`. */
export function thingTitle({ kind, module, name }: PulseTakenThing): string {
    const place = placeName(module);
    if (kind === 'pdf') return `${place} PDF${name ? `, ${name}` : ''}`;
    if (kind === 'print') return isNamedPlace(module) ? `${place} page` : 'Another page';
    if (name) return `${name}, ${place} report`;
    return module === 'pulse' ? 'Pulse team numbers' : module === 'audit-log' ? place : `${place} list`;
}
