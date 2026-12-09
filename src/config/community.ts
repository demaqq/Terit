/**
 * Links to the Terit community and support channels. Set them in .env (VITE_COMMUNITY_URL,
 * VITE_SUPPORT_URL) once the Telegram group or channel exists; empty values hide the links.
 */
export const COMMUNITY_URL: string = import.meta.env.VITE_COMMUNITY_URL || '';
export const SUPPORT_URL: string = import.meta.env.VITE_SUPPORT_URL || '';
