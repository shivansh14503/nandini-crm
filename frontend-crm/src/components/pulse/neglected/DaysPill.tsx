import HourglassEmptyIcon from '@mui/icons-material/HourglassEmpty';
import { InputAdornment, MenuItem, TextField } from '@mui/material';
import { pillFieldSx } from '@/components/dashboards/filters/pill';
import { dash } from '@/components/dashboards/kit/dash';
import { NEGLECTED_DAYS, type NeglectedDays } from '../tabs';

/** For how many days nothing has happened on a record before it is in the list. */
export const DaysPill = ({ value, onChange }: { value: NeglectedDays; onChange: (days: NeglectedDays) => void }) => (
    <TextField
        select
        size="small"
        value={value}
        onChange={(event) => onChange(Number(event.target.value) as NeglectedDays)}
        sx={{ ...pillFieldSx, flex: { xs: '1 1 0', sm: '0 0 auto' }, minWidth: 0 }}
        slotProps={{
            input: {
                startAdornment: (
                    <InputAdornment position="start">
                        <HourglassEmptyIcon sx={{ fontSize: 17 }} />
                    </InputAdornment>
                ),
            },
            select: { MenuProps: { slotProps: { paper: { sx: { mt: '6px', borderRadius: '12px', boxShadow: dash.shadowPop } } } } },
            htmlInput: { 'aria-label': 'Untouched for' },
        }}
    >
        {NEGLECTED_DAYS.map((days) => (
            <MenuItem key={days} value={days} sx={{ fontSize: '0.8125rem', minHeight: 36 }}>
                {days} days untouched
            </MenuItem>
        ))}
    </TextField>
);
