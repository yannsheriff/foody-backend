import { ApiProperty } from '@nestjs/swagger';

export type WrapTheme = 'cream' | 'olive' | 'deep' | 'gold';

/**
 * Une story. Les fronts (web, iOS) sont de simples moteurs de rendu : toute la
 * copy et les chiffres viennent d'ici — une seule source, pas de miroir à tenir.
 *
 * kind → champs utilisés :
 *  - intro   : eyebrow, title, caption
 *  - number  : eyebrow, value (+ decimals), unit, caption
 *  - pair    : eyebrow, pair[2], caption
 *  - bars    : eyebrow, title, bars[], caption
 *  - list    : eyebrow, title, items[], caption
 *  - profile : eyebrow, emoji, title, caption (accroche), wink
 *  - summary : eyebrow, title, emoji, items[4], badge, caption
 */
export interface WrapSlide {
  kind: 'intro' | 'number' | 'pair' | 'bars' | 'list' | 'profile' | 'summary';
  theme: WrapTheme;
  eyebrow: string;
  title?: string;
  caption?: string;
  value?: number;
  decimals?: number;
  unit?: string;
  emoji?: string;
  wink?: string;
  pair?: { label: string; value: string; sub: string }[];
  bars?: { label: string; emoji: string; pct: number }[];
  items?: { emoji: string; value: string; label: string }[];
  badge?: { id: string; title: string; emoji: string };
}

export interface WrapPayload {
  year: number;
  profileId: string;
  slides: WrapSlide[];
}

export class WrapDto {
  @ApiProperty({ example: 2026 }) year!: number;

  @ApiProperty({
    enum: ['unavailable', 'ineligible', 'ready'],
    description:
      'unavailable = hors période (avant la sortie / après fin janvier) · ineligible = pas assez de jours notés · ready = stories disponibles',
  })
  status!: 'unavailable' | 'ineligible' | 'ready';

  @ApiProperty({
    example: false,
    description: 'Stories regardées jusqu’au bout (badge souvenir obtenu).',
  })
  seen!: boolean;

  @ApiProperty({
    nullable: true,
    description:
      'Stories figées (calculées une fois à la première lecture). Null si status ≠ ready.',
  })
  wrap!: WrapPayload | null;
}

export class WrapSeenDto {
  @ApiProperty({ example: true }) ok!: true;
  @ApiProperty({ example: 'wrap-2026' }) badgeId!: string;
}
