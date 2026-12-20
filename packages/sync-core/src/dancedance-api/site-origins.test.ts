import { describe, expect, it } from 'vitest';
import { DANCEDANCE_SITE_ORIGIN, DANCEDANCE_SITE_ORIGINS, getSiteOrigins } from './site-origins';

const BOTH_REAL_ORIGINS = ['https://superstep.gg', 'https://dancedance.studio'];

describe('the superstep site’s origins', () => {
  it('lists the main address first, then the earlier one', () => {
    expect(DANCEDANCE_SITE_ORIGINS).toEqual(BOTH_REAL_ORIGINS);
    expect(DANCEDANCE_SITE_ORIGIN).toBe('https://superstep.gg');
  });

  it('gives both real addresses for either of them, with or without a slash or a path', () => {
    for (const siteUrl of ['https://superstep.gg', 'https://superstep.gg/', 'https://dancedance.studio', 'https://dancedance.studio/play']) {
      expect(getSiteOrigins(siteUrl)).toEqual(BOTH_REAL_ORIGINS);
    }
  });

  it('gives a development site only its own origin', () => {
    expect(getSiteOrigins('http://localhost:8787')).toEqual(['http://localhost:8787']);
    expect(getSiteOrigins('https://superstep.example.com/')).toEqual(['https://superstep.example.com']);
  });

  it('never gives the real addresses for a look-alike, plain http, a "www." or text that is not an address', () => {
    for (const siteUrl of ['https://superstep.gg.evil.example', 'http://superstep.gg', 'https://www.superstep.gg', 'http://dancedance.studio']) {
      expect(getSiteOrigins(siteUrl)).toEqual([new URL(siteUrl).origin]);
    }
    expect(getSiteOrigins('not an address')).toEqual([]);
    expect(getSiteOrigins('file:///C:/superstep.gg')).toEqual([]);
  });
});
