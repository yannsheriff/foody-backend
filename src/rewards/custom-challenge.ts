import { Days } from '@prisma/client';
import {
  computeDayScore,
  isDayFullyTracked,
} from '../insights/insights.scoring';
import { COIN_GAINS } from '../economy/economy.constants';
import {
  FLAVOR_POINTS,
  kindLabel,
  WeeklyChallengeDef,
  WeeklyKind,
  weeklyById,
} from './weekly-catalog.constants';

// Défi « sur mesure » (12/2026) — 3ᵉ option à côté des 2 offres : l'utilisateur
// choisit une catégorie (un repas léger / sport / note), un niveau d'exigence
// et un nombre de jours. Fonctions PURES.
//
// Stockage SANS colonne dédiée : tout est encodé dans `weekly_challenges` —
//   challenge_id = « custom:<famille>:<niveau> » (ex. custom:soir:tres-leger)
//   target       = nombre de jours choisi
//   flavor       = 'accessible' | 'ambitious' | 'free' (figé à la création)
// Les ids sont persistés : ne jamais renommer une famille ou un niveau.

export const CUSTOM_PREFIX = 'custom:';

export type CustomFamily = 'matin' | 'midi' | 'soir' | 'sport' | 'note';
export type CustomFlavor = 'accessible' | 'ambitious' | 'free';

interface LevelSpec {
  id: string;
  label: string;
  // Difficulté (échelle ELO) pour 1…7 jours sur une semaine PLEINE. Calée sur
  // les ratings du catalogue pour les combinaisons qui y existent (ex. soir
  // léger ×3 = w-soir-3 = 1350), interpolée/extrapolée ailleurs. TUNABLE.
  ratings: readonly [number, number, number, number, number, number, number];
  qualifies: (d: Days) => boolean;
  title: (n: number) => string;
  description: string;
}

interface FamilySpec {
  id: CustomFamily;
  kind: WeeklyKind; // famille d'affichage (libellé + kindId au wire)
  emoji: string;
  levels: LevelSpec[];
}

const plural = (n: number) => (n > 1 ? 's' : '');
const harder = (r: LevelSpec['ratings'], by: number): LevelSpec['ratings'] =>
  r.map((v) => Math.min(1900, v + by)) as unknown as LevelSpec['ratings'];

function mealLevels(
  field: 'morning_score' | 'afternoon_score' | 'evening_score',
  noun: string,
  what: string,
  ratings: LevelSpec['ratings'],
): LevelSpec[] {
  return [
    {
      id: 'leger',
      label: 'Léger',
      ratings,
      qualifies: (d) => d[field] === 'leger' || d[field] === 'tresLeger',
      title: (n) => `${n} ${noun}${plural(n)} léger${plural(n)} cette semaine`,
      description: `${what} en léger ou très léger, peu importe le reste.`,
    },
    {
      id: 'tres-leger',
      label: 'Très léger',
      ratings: harder(ratings, 200),
      qualifies: (d) => d[field] === 'tresLeger',
      title: (n) =>
        `${n} ${noun}${plural(n)} très léger${plural(n)} cette semaine`,
      description: `${what} en très léger uniquement, peu importe le reste.`,
    },
  ];
}

function noteLevel(min: number, ratings: LevelSpec['ratings']): LevelSpec {
  return {
    id: String(min),
    label: `${min}+`,
    ratings,
    qualifies: (d) => isDayFullyTracked(d) && computeDayScore(d) >= min,
    title: (n) => `Atteindre ${min}+ sur ${n} jour${plural(n)} cette semaine`,
    description: `Une journée compte quand ses 3 repas sont saisis et que sa note atteint ${min}/10.`,
  };
}

export const CUSTOM_FAMILIES: FamilySpec[] = [
  {
    id: 'matin',
    kind: 'matin-leger',
    emoji: '🌅',
    levels: mealLevels(
      'morning_score',
      'matin',
      'Le petit-déj',
      [900, 1050, 1150, 1300, 1450, 1575, 1700],
    ),
  },
  {
    id: 'midi',
    kind: 'midi-leger',
    emoji: '🥙',
    levels: mealLevels(
      'afternoon_score',
      'déjeuner',
      'Le déjeuner',
      [950, 1150, 1300, 1450, 1600, 1725, 1850],
    ),
  },
  {
    id: 'soir',
    kind: 'soir-leger',
    emoji: '🌙',
    levels: mealLevels(
      'evening_score',
      'dîner',
      'Le dîner',
      [950, 1150, 1350, 1500, 1650, 1750, 1850],
    ),
  },
  {
    id: 'sport',
    kind: 'sport',
    emoji: '🏃',
    levels: [
      {
        id: 'active',
        label: 'J’ai bougé',
        ratings: [850, 1000, 1150, 1275, 1400, 1525, 1650],
        qualifies: (d) =>
          d.sport_level === 'active' ||
          d.sport_level === 'normal' ||
          d.sport_level === 'intense',
        title: (n) => `Bouger ${n} jour${plural(n)} cette semaine`,
        description:
          'Une journée active suffit — une vraie séance compte aussi.',
      },
      {
        id: 'normal',
        label: 'Séance',
        ratings: [1050, 1300, 1550, 1800, 1900, 1900, 1900],
        qualifies: (d) =>
          d.sport_level === 'normal' || d.sport_level === 'intense',
        title: (n) => `${n} séance${plural(n)} de sport cette semaine`,
        description: 'Une vraie séance, normale ou intense.',
      },
      {
        id: 'intense',
        label: 'Intense',
        ratings: [1300, 1600, 1850, 1900, 1900, 1900, 1900],
        qualifies: (d) => d.sport_level === 'intense',
        title: (n) =>
          `${n} séance${plural(n)} intense${plural(n)} cette semaine`,
        description: 'Seules les séances intenses comptent.',
      },
    ],
  },
  {
    id: 'note',
    kind: 'note',
    emoji: '⭐',
    levels: [
      noteLevel(7, [900, 1175, 1350, 1500, 1650, 1750, 1850]),
      noteLevel(8, [1250, 1425, 1600, 1750, 1900, 1900, 1900]),
      noteLevel(9, [1500, 1675, 1850, 1900, 1900, 1900, 1900]),
    ],
  },
];

export function isCustomId(id: string): boolean {
  return id.startsWith(CUSTOM_PREFIX);
}

export function customId(family: string, level: string): string {
  return `${CUSTOM_PREFIX}${family}:${level}`;
}

interface ParsedCustom {
  family: FamilySpec;
  level: LevelSpec;
}

export function parseCustomId(id: string): ParsedCustom | null {
  if (!isCustomId(id)) return null;
  const [familyId, levelId] = id.slice(CUSTOM_PREFIX.length).split(':');
  const family = CUSTOM_FAMILIES.find((f) => f.id === familyId);
  const level = family?.levels.find((l) => l.id === levelId);
  return family && level ? { family, level } : null;
}

/**
 * Difficulté d'un défi sur mesure : la table du niveau au nombre de jours visé,
 * plus un bonus de « serrage » quand il est choisi en cours de semaine. Viser
 * N jours sur les `daysLeft` restants laisse moins de marge que sur 7 : bonus
 * nul sur une semaine pleine, maximal (CUSTOM_TIGHT_BONUS) quand il faut
 * réussir tous les jours restants. Volontairement plus doux que l'équivalent
 * linéaire « N × 7 / daysLeft », qui transformait « un dîner léger ce
 * dimanche » en défi de haut de catalogue.
 */
export const CUSTOM_TIGHT_BONUS = 150;

export function customRating(
  level: Pick<LevelSpec, 'ratings'>,
  days: number,
  daysLeft: number,
): number {
  const span = Math.min(7, Math.max(1, daysLeft));
  const n = Math.min(span, Math.max(1, Math.round(days)));
  const base = level.ratings[n - 1];
  if (n >= 7) return base;
  const tightness = (n / span - n / 7) / (1 - n / 7); // 0 (7 j) … 1 (n = span)
  return Math.min(1900, Math.round(base + CUSTOM_TIGHT_BONUS * tightness));
}

// Un défi sur mesure rapporte selon sa difficulté, relative au niveau (ELO)
// de l'utilisateur ET bornée par des planchers absolus — plus stricts que les
// bandes des offres : on ne se sert pas soi-même un « ambitieux » à 1 jour.
// Sous le seuil accessible, le défi reste jouable mais ne rapporte rien.
export const CUSTOM_ACCESSIBLE_FROM = -150; // = ACCESSIBLE_OFFSET[0]
export const CUSTOM_AMBITIOUS_FROM = 75; // milieu de la bande ambitieuse
export const CUSTOM_ACCESSIBLE_MIN = 1050; // ex. 2 matins légers, 1 séance
export const CUSTOM_AMBITIOUS_MIN = 1350; // ex. 3 dîners légers, 7+ sur 3 jours

export function customFlavor(rating: number, elo: number): CustomFlavor {
  if (rating >= Math.max(elo + CUSTOM_AMBITIOUS_FROM, CUSTOM_AMBITIOUS_MIN))
    return 'ambitious';
  if (rating >= Math.max(elo + CUSTOM_ACCESSIBLE_FROM, CUSTOM_ACCESSIBLE_MIN))
    return 'accessible';
  return 'free';
}

function toDef(
  p: ParsedCustom,
  id: string,
  target: number,
): WeeklyChallengeDef {
  return {
    id,
    emoji: p.family.emoji,
    title: p.level.title(target),
    kind: p.family.kind,
    kindLabel: kindLabel(p.family.kind),
    description: p.level.description,
    rating: customRating(p.level, target, 7),
    total: target,
    qualifies: p.level.qualifies,
  };
}

/**
 * Définition d'un défi persisté, catalogue OU sur mesure. Pour un sur-mesure
 * la def est synthétisée à l'objectif figé (`total = target`, titre accordé).
 */
export function challengeDefFor(
  challengeId: string,
  target: number,
): WeeklyChallengeDef | undefined {
  if (!isCustomId(challengeId)) return weeklyById(challengeId);
  const parsed = parseCustomId(challengeId);
  return parsed ? toDef(parsed, challengeId, target) : undefined;
}

// ─── Constructeur (server-driven) ───────────────────────────
// Les fronts ne portent AUCUNE règle : GET /me/rewards leur sert toutes les
// combinaisons réglables cette semaine (catégorie × créneau × niveau × jours)
// avec leur titre, leur cran et leur récompense déjà calculés — même principe
// que le Wrap (pas de miroir de textes ni de barème à tenir).

const CUSTOM_CATEGORIES: {
  id: string;
  label: string;
  emoji: string;
  description: string;
  levelsLabel: string;
  families: { id: CustomFamily; label: string }[];
}[] = [
  {
    id: 'repas',
    label: 'Un repas',
    emoji: '🍽️',
    description: 'Alléger le matin, le midi ou le soir.',
    levelsLabel: 'À quel point ?',
    families: [
      { id: 'matin', label: 'Matin' },
      { id: 'midi', label: 'Midi' },
      { id: 'soir', label: 'Soir' },
    ],
  },
  {
    id: 'sport',
    label: 'Le sport',
    emoji: '🏃',
    description: 'Bouger, de la journée active à la séance intense.',
    levelsLabel: 'Quel effort ?',
    families: [{ id: 'sport', label: 'Sport' }],
  },
  {
    id: 'note',
    label: 'La note',
    emoji: '⭐',
    description: 'Viser haut sur la note du jour.',
    levelsLabel: 'Quelle note viser ?',
    families: [{ id: 'note', label: 'Note' }],
  },
];

export interface CustomVariant {
  challengeId: string;
  slot: string | null; // créneau (catégorie « repas »), sinon null
  level: string;
  days: number;
  emoji: string;
  title: string;
  description: string;
  flavor: CustomFlavor;
  rewardPoints: number;
  rewardCoins: number;
}

export interface CustomCategory {
  id: string;
  label: string;
  emoji: string;
  description: string;
  slots: { id: string; label: string; emoji: string }[] | null;
  levelsLabel: string;
  levels: { id: string; label: string }[];
  variants: CustomVariant[];
}

export interface CustomBuilder {
  maxDays: number;
  categories: CustomCategory[];
}

export const CUSTOM_REWARDS: Record<
  CustomFlavor,
  { points: number; coins: number }
> = {
  free: { points: 0, coins: 0 },
  accessible: {
    points: FLAVOR_POINTS.accessible,
    coins: COIN_GAINS.challengeAccessible,
  },
  ambitious: {
    points: FLAVOR_POINTS.ambitious,
    coins: COIN_GAINS.challengeAmbitious,
  },
};

export function buildCustomBuilder(
  elo: number,
  daysLeft: number,
): CustomBuilder {
  const maxDays = Math.min(7, Math.max(1, daysLeft));
  const categories = CUSTOM_CATEGORIES.map((cat) => {
    const families = cat.families.map(
      (f) => CUSTOM_FAMILIES.find((spec) => spec.id === f.id)!,
    );
    const multi = families.length > 1;
    const variants: CustomVariant[] = [];
    for (const family of families) {
      for (const level of family.levels) {
        for (let days = 1; days <= maxDays; days++) {
          const flavor = customFlavor(customRating(level, days, maxDays), elo);
          variants.push({
            challengeId: customId(family.id, level.id),
            slot: multi ? family.id : null,
            level: level.id,
            days,
            emoji: family.emoji,
            title: level.title(days),
            description: level.description,
            flavor,
            rewardPoints: CUSTOM_REWARDS[flavor].points,
            rewardCoins: CUSTOM_REWARDS[flavor].coins,
          });
        }
      }
    }
    return {
      id: cat.id,
      label: cat.label,
      emoji: cat.emoji,
      description: cat.description,
      slots: multi
        ? cat.families.map((f, i) => ({
            id: f.id,
            label: f.label,
            emoji: families[i].emoji,
          }))
        : null,
      levelsLabel: cat.levelsLabel,
      levels: families[0].levels.map((l) => ({ id: l.id, label: l.label })),
      variants,
    };
  });
  return { maxDays, categories };
}
