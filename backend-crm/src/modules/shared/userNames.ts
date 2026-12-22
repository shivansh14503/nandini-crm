import { prisma } from '../../config/prisma.js';

/** Lowercased username → full name (the username when blank). */
export async function userNames(usernames: readonly string[]): Promise<Map<string, string>> {
    const wanted = [...new Set(usernames.filter(Boolean))];
    if (wanted.length === 0) return new Map();
    const rows = await prisma.user.findMany({ where: { username: { in: wanted } }, select: { username: true, fullName: true } });
    return new Map(rows.map((r) => [r.username.toLowerCase(), r.fullName.trim() || r.username]));
}
