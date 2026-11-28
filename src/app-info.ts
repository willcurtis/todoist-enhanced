/** Identity of this fork. Upstream credit is retained in About and NOTICE.txt. */
export const APP_NAME = 'The Tech Shed for Todoist';
export const VERSION = '2.40.0';
export const AUTHOR = 'The Tech Shed';
export const AUTHOR_AVATAR_URL = `${import.meta.env.BASE_URL}brand-logo.png`;
export const SITE_URL = 'https://thetechshed.dev';
export const GITHUB_URL = 'https://github.com/willcurtis/todoist-enhanced';
export const AUTHOR_GITHUB_URL = 'https://github.com/willcurtis';
/** Existing support placements now link to this fork, without soliciting donations. */
export const COFFEE_URL = GITHUB_URL;
export const FEEDBACK_URL = `${GITHUB_URL}/issues`;
export const TODOIST_DEVELOPER_URL = 'https://app.todoist.com/app/settings/integrations/developer';
export const UPSTREAM_URL = 'https://github.com/julesvbertolino/todoist-enhanced';

export const coffeeUrl = (_placement: string): string => { void _placement; return GITHUB_URL; };

/** No branded desktop release is distributed by this fork. */
export const MAC_APP_LATEST = '0.0.0';
