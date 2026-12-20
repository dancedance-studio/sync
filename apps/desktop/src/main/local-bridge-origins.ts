import { DANCEDANCE_SITE_ORIGINS } from '@dancedance/sync-core';

/**
 * The website addresses the local bridge answers. An installed (packaged) Sync answers only the real site, at both of
 * its addresses. A development run also answers the test site it syncs with (DANCEDANCE_SITE_URL) and any origins
 * listed in DANCEDANCE_BRIDGE_DEV_ORIGINS, so the site can be tried on this computer; a release build ignores both.
 */
export function getLocalBridgeOrigins({ isPackaged, siteUrl, developmentOriginsText }: { isPackaged: boolean; siteUrl: string; developmentOriginsText: string | undefined }): string[] {
  if (isPackaged) return [...DANCEDANCE_SITE_ORIGINS];
  const developmentOrigins = [siteUrl, ...(developmentOriginsText ?? '').split(',')].flatMap((text) => getWebOriginOrNull(text.trim()) ?? []);
  return [...new Set([...DANCEDANCE_SITE_ORIGINS, ...developmentOrigins])];
}

/** Only a plain http(s) origin: nothing after the port, so "https://superstep.gg.example" never slips in by prefix. */
function getWebOriginOrNull(text: string): string | null {
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.origin;
  } catch {
    return null;
  }
}
