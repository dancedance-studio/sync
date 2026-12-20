/**
 * The superstep site answers at both of these addresses, the main one first. Both stay trusted so the site can move
 * between them without breaking a copy of Sync that has not updated yet, or a song a copy started at the other one.
 */
export const DANCEDANCE_SITE_ORIGINS = ['https://superstep.gg', 'https://dancedance.studio'] as const;
/** The site's main address. */
export const DANCEDANCE_SITE_ORIGIN = DANCEDANCE_SITE_ORIGINS[0];

/**
 * The origins that count as the superstep site for an app set to `siteUrl`: both real addresses when it is one of
 * them, otherwise only its own origin (a development site never shares trust with the real ones), and none for text
 * that is not a web address. Exact origins only, so a look-alike host, plain http or a "www." never matches.
 */
export function getSiteOrigins(siteUrl: string): string[] {
  const siteOrigin = getOriginOrNull(siteUrl);
  if (siteOrigin === null) return [];
  const realOrigins: readonly string[] = DANCEDANCE_SITE_ORIGINS;
  return realOrigins.includes(siteOrigin) ? [...realOrigins] : [siteOrigin];
}

/** An address without a real origin of its own (such as a file:// path) is never the site. */
function getOriginOrNull(value: string): string | null {
  try {
    const origin = new URL(value).origin;
    return origin === 'null' ? null : origin;
  } catch {
    return null;
  }
}
