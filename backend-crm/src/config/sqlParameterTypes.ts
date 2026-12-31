import sql from 'mssql';

/** Longest text SQL Server takes as NVARCHAR(n); longer text can only be NVARCHAR(MAX). */
export const TEXT_PARAMETER_LENGTH = 4000;

let applied = false;

/**
 * Sends every text parameter to SQL Server as NVARCHAR(4000) (CRM-757).
 *
 * The Prisma adapter hands each value to the driver without a type (`request.input(name, value)`), and the driver
 * then declares text as NVARCHAR(<length of the value>) and an empty value as NVARCHAR(1). SQL Server keeps a plan
 * per statement text *and* parameter declaration, so one statement was compiled again for every new length of the
 * text in it: a search for a 5-letter word and one for a 6-letter word shared nothing. Measured on a first search,
 * that compiling was half the time, and the plan cache held about twice the plans.
 *
 * With one declaration a statement is compiled once whatever the text. Only values the driver would type itself
 * are touched, and only where NVARCHAR(4000) holds them:
 *   - text of up to 4,000 characters, and null (which converts to any column type but binary, and the adapter sends
 *     a null for a binary column with its own type);
 *   - longer text stays NVARCHAR(MAX), as before. MAX for everything would be far worse: SQL Server then scans
 *     where it would seek.
 *
 * The driver has a type map (`sql.map`), but it picks by JavaScript type alone, and text over 4,000 characters
 * declared NVARCHAR(4000) is refused. So `Request.input` is wrapped instead: its two-argument form is the driver's
 * documented "work the type out" call, the only one changed.
 */
export function sendTextParametersAsOneType(): void {
    if (applied) return;
    applied = true;
    const input = sql.Request.prototype.input;
    sql.Request.prototype.input = function (this: sql.Request, ...args: unknown[]): sql.Request {
        const [name, value] = args;
        if (args.length === 2 && fitsTextParameter(value)) {
            return input.call(this, name as string, sql.NVarChar(TEXT_PARAMETER_LENGTH), value);
        }
        return (input as (...all: unknown[]) => sql.Request).apply(this, args);
    } as typeof input;
}

/** Text of up to 4,000 characters, or no value. */
function fitsTextParameter(value: unknown): boolean {
    return value === null || value === undefined || (typeof value === 'string' && value.length <= TEXT_PARAMETER_LENGTH);
}
