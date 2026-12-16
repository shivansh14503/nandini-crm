import { connection } from 'next/server';

/**
 * The build this server is running (CRM-554), for open tabs to compare with their own (`AppUpdateWatcher`): after a
 * deploy they offer "Update available · Refresh". Answered at request time and never cached, so a restarted server's
 * new id is seen at once. A file-like path (`.json`) so the sign-in redirect in proxy.ts leaves it alone.
 */
export async function GET(): Promise<Response> {
    await connection();
    return Response.json(
        { buildId: process.env.NEXT_PUBLIC_CRM_BUILD_ID || 'dev' },
        { headers: { 'Cache-Control': 'no-store' } },
    );
}
