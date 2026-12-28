import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import { PillButton, type PillButtonProps } from './PillButton';

/** Makes an Excel file of what a screen shows. */
export const ExportButton = ({ busy, ...button }: Pick<PillButtonProps, 'onClick' | 'menu'> & { busy: boolean }) => (
    <PillButton Icon={FileDownloadOutlinedIcon} disabled={busy} {...button}>
        {busy ? 'Exporting…' : 'Export'}
    </PillButton>
);
