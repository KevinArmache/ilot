import { ImageResponse } from 'next/og';
import { loadTranslations } from '@/i18n/translations';
import { BRAND_COLORS, ISLAND_MARK } from '@/lib/brand';
import { SITE_NAME } from '@/lib/site';

export const OG_SIZE = { width: 1200, height: 630 };

/**
 * Image de partage (Open Graph / Twitter), 1200 × 630.
 *
 * @param {import('@/i18n/config').Locale} locale
 */
export async function renderOgImage(locale) {
  const t = await loadTranslations(locale);
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 96px',
        background: `linear-gradient(135deg, ${BRAND_COLORS.lagoonDeep} 0%, ${BRAND_COLORS.lagoon} 100%)`,
        color: BRAND_COLORS.foam,
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', maxWidth: 620 }}>
        <div style={{ fontSize: 120, fontWeight: 800, letterSpacing: -4 }}>{SITE_NAME}</div>
        <div style={{ fontSize: 52, lineHeight: 1.15, marginTop: 16, color: BRAND_COLORS.sand }}>{t.og.tagline}</div>
      </div>
      <svg width={420} height={420} viewBox={ISLAND_MARK.viewBox}>
        {ISLAND_MARK.shapes.map(({ d, fill }) => (
          <path key={d} d={d} fill={fill} />
        ))}
      </svg>
    </div>,
    OG_SIZE,
  );
}
