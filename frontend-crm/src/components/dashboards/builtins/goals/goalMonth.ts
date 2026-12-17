const MONTH_NAME = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** A goal month (`YYYY-MM`) by name: "December 2026". */
export const monthName = (key: string): string => MONTH_NAME.format(new Date(`${key}-01T00:00:00Z`));
