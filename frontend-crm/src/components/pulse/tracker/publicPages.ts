/** Pages anybody can open without signing in: not the CRM. */
const PUBLIC_PAGES = ['/login', '/forgot-password', '/set-password', '/book/', '/web-forms/'];

export const isPublicPage = (path: string): boolean => PUBLIC_PAGES.some((page) => path === page || path.startsWith(page));
