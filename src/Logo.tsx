/**
 * The Cap Court mark: two nested Cs with rounded ends, the three-point line
 * in white and the key in gold. The same shape as scripts/make-icons.mjs draws.
 */
import Svg, { Path } from 'react-native-svg';

export const LOGO_WHITE = '#ffffff';
export const LOGO_GOLD = '#facc15';

export const OUTER_C = 'M98 17 H78 A43 43 0 0 0 78 103 H98';
export const INNER_C = 'M98 46 H74 A14 14 0 0 0 74 74 H98';
/** How long the outer C is from tip to tip, in the mark's own units. */
export const OUTER_LENGTH = 40 + Math.PI * 43;
/** The mark sits a little right of the middle of its grid; this box centres it. */
export const LOGO_BOX = '6.5 0 120 120';

export const OUTER_STROKE = { fill: 'none', strokeWidth: 15, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
export const INNER_STROKE = { fill: 'none', strokeWidth: 13, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export function Logo({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox={LOGO_BOX} accessibilityLabel="Cap Court">
      <Path d={OUTER_C} stroke={LOGO_WHITE} {...OUTER_STROKE} />
      <Path d={INNER_C} stroke={LOGO_GOLD} {...INNER_STROKE} />
    </Svg>
  );
}
