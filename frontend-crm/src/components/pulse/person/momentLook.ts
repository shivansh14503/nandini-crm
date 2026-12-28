import type { SvgIconComponent } from '@mui/icons-material';
import CallOutlinedIcon from '@mui/icons-material/CallOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import EventOutlinedIcon from '@mui/icons-material/EventOutlined';
import LoginIcon from '@mui/icons-material/Login';
import MailOutlinedIcon from '@mui/icons-material/MailOutlined';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import type { PulseMoment } from '@/types/pulseScreens.types';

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
};

/** What they did, up to the record it was about: `Status changed`, `Emailed`. */
export const didText = ({ kind, action, record }: PulseMoment): string => (kind === 'email' && !record ? 'Sent an email' : (action ?? MOMENT_LOOK[kind].verb));
