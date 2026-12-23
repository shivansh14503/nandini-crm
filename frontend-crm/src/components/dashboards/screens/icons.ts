import type { SvgIconComponent } from '@mui/icons-material';
import AutorenewOutlinedIcon from '@mui/icons-material/AutorenewOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import InsightsOutlinedIcon from '@mui/icons-material/InsightsOutlined';
import SupportAgentOutlinedIcon from '@mui/icons-material/SupportAgentOutlined';
import WbSunnyOutlinedIcon from '@mui/icons-material/WbSunnyOutlined';
import type { ScreenKey } from '@/types/dashboardScreens.types';

/** The fixed screens' icons, on the phone's sheet and in the widget library. */
export const SCREEN_ICONS: Readonly<Record<ScreenKey, SvgIconComponent>> = {
    today: WbSunnyOutlinedIcon,
    sales: InsightsOutlinedIcon,
    support: SupportAgentOutlinedIcon,
    team: GroupsOutlinedIcon,
    renewals: AutorenewOutlinedIcon,
};
