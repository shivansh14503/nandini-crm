/**
 * Loads every module that declares a company setting (`defineSetting`), so the settings registry is complete before
 * the admin settings API answers. Add one import per settings file, e.g.
 *
 *   import '../security/passwordPolicy.settings.js';
 *
 * No setting is declared yet: the first ones arrive with the admin pages of Phase 19 P1 (password, sessions,
 * security settings).
 */
export {};
