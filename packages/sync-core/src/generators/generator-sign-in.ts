import { getSiteOrigins } from '../dancedance-api/site-origins';

/**
 * How Sync signs in to superstep's own generator. The app passes it only for that generator; community generators
 * never get it (see "Signing in" in generators.md).
 */
export interface GeneratorSignIn {
  /** The superstep site's address. The token is only ever sent to the site's addresses, whatever the caller passes it with. */
  siteUrl: string;
  deviceToken: string;
}

/**
 * The Authorization header for a request, or none. Checking every URL here, rather than trusting the caller to pass
 * the sign-in only for the right generator, means a mistake elsewhere can never leak the token to another address.
 */
export function getSignInHeaders({ signIn, url }: { signIn: GeneratorSignIn | null | undefined; url: string }): Record<string, string> {
  if (!signIn || !isOnSignInSite({ signIn, url })) return {};
  return { Authorization: `Bearer ${signIn.deviceToken}` };
}

/**
 * True when the URL is on one of the superstep site's addresses, so it may get the token. Both real addresses count,
 * so a song started at one of them still finishes after the app moves to the other.
 */
export function isOnSignInSite({ signIn, url }: { signIn: GeneratorSignIn | null | undefined; url: string }): boolean {
  if (!signIn) return false;
  const urlOrigin = getOriginOrNull(url);
  return urlOrigin !== null && getSiteOrigins(signIn.siteUrl).includes(urlOrigin);
}

function getOriginOrNull(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}
