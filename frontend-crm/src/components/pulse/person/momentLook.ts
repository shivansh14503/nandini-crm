import type { SvgIconComponent } from '@mui/icons-material';
import CallOutlinedIcon from '@mui/icons-material/CallOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import EventOutlinedIcon from '@mui/icons-material/EventOutlined';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import LoginIcon from '@mui/icons-material/Login';
import MailOutlinedIcon from '@mui/icons-material/MailOutlined';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import type { PulseMoment, PulseRecord } from '@/types/pulseScreens.types';
import { thingTitle } from '../exports/takenText';

interface MomentLook {
    Icon: SvgIconComponent;
    /** Before the record. */
    verb: string;
    /** In place of its module. */
    is?: string;
}

/** How each thing a person did is drawn and written, in the graph of their day and in the list under it. */
export const MOMENT_LOOK: Readonly<Record<PulseMoment['kind'], MomentLook>> = {
    change: { Icon: EditOutlinedIcon, verb: 'Changed' },
    open: { Icon: VisibilityOutlinedIcon, verb: 'Opened' },
    call: { Icon: CallOutlinedIcon, verb: '', is: 'Call' },
    meeting: { Icon: EventOutlinedIcon, verb: '', is: 'Meeting' },
    visit: { Icon: PlaceOutlinedIcon, verb: '', is: 'Visit' },
    email: { Icon: MailOutlinedIcon, verb: 'Emailed' },
    signin: { Icon: LoginIcon, verb: 'Signed in' },
    export: { Icon: FileDownloadOutlinedIcon, verb: 'Exported' },
    pdf: { Icon: PictureAsPdfOutlinedIcon, verb: 'Made a PDF of' },
    print: { Icon: PrintOutlinedIcon, verb: 'Printed' },
};

/** The record a moment is about; null for a list that was exported or a page that was printed. */
export const recordOf = ({ kind, record }: PulseMoment): PulseRecord | null => (kind === 'export' || (kind === 'print' && !record?.id) ? null : record);

/** What they did, up to the record it was about: `Status changed`, `Emailed`; whole when it was about none. */
export function didText(moment: PulseMoment): string {
    const { kind, action, text, record } = moment;
    const { verb } = MOMENT_LOOK[kind];
    if (kind === 'email' && !record) return 'Sent an email';
    if ((kind === 'export' || kind === 'print') && record && !recordOf(moment)) return `${verb}: ${thingTitle({ kind, module: record.module, name: text })}`;
    return action ?? verb;
}
