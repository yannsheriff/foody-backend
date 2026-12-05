import { Days, Score } from '@prisma/client';
import {
  computeDayScore,
  isDayFullyTracked,
  startOfDay,
  ymd,
} from '../insights/insights.scoring';
import { recordStreakWithBridges } from '../economy/freeze.progress';
import {
  WRAP_BADGE,
  WRAP_MIN_DAYS,
  WRAP_WINDOW_END,
  WRAP_WINDOW_START,
  WRAP_YEAR,
} from './wrap.constants';
import { WrapPayload, WrapSlide } from './dto/wrap.dto';

// Logique PURE du Wrap : stats de l'année → profil → stories. Aucune I/O.
// La copy vit ici (voix maison : « tu », bienveillant, clin d'œil pince-sans-rire,
// jamais de culpabilisation ni de métaphore culinaire).

export interface WrapInput {
  days: Days[];
  /** Jours couverts par un gel de flamme (clés YYYY-MM-DD) — comme la flamme du profil. */
  bridges: Set<string>;
  firstName: string | null;
  challengesWon: number;
  coinsEarned: number;
  monthlyBadges: number;
  achievements: number;
}

export type WrapProfileId =
  | 'metronome'
  | 'plume'
  | 'moteur'
  | 'phenix'
  | 'bonvivant'
  | 'sage'
  | 'equilibriste';

export interface WrapStats {
  daysTracked: number;
  longestStreak: number;
  average: number;
  bestMonth: { month: number; average: number } | null;
  /** % par niveau (kebab), somme ≈ 100. */
  repartition: Record<string, number>;
  lightShare: number;
  heavyShare: number;
  bestWeekday: { weekday: number; average: number } | null;
  worstWeekday: { weekday: number; average: number } | null;
  sessions: number;
  intense: number;
  active: number;
  rest: number;
  /** Part des jours notés avec une vraie séance (0..1). */
  sessionShare: number;
  /** Jours notés / jours écoulés depuis le premier jour noté (0..1). */
  assiduity: number;
  comebacks: number;
  eveningHeavyShare: number;
  snackAverage: number;
  /** Jours notés avec un grignotage renseigné. */
  snackNoted: number;
}

const DAY_MS = 86_400_000;
const MONTHS = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
];
const WEEKDAYS = [
  'dimanche',
  'lundi',
  'mardi',
  'mercredi',
  'jeudi',
  'vendredi',
  'samedi',
];
const LEVELS: { key: Score; wire: string; label: string; emoji: string }[] = [
  { key: 'tresLeger', wire: 'tres-leger', label: 'Très léger', emoji: '🥬' },
  { key: 'leger', wire: 'leger', label: 'Léger', emoji: '🥗' },
  { key: 'normal', wire: 'normal', label: 'Normal', emoji: '🍱' },
  { key: 'copieux', wire: 'copieux', label: 'Copieux', emoji: '🍔' },
  {
    key: 'tresCopieux',
    wire: 'tres-copieux',
    label: 'Très copieux',
    emoji: '🍕',
  },
];
const HEAVY: Score[] = ['copieux', 'tresCopieux'];
const LIGHT: Score[] = ['tresLeger', 'leger'];

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
/** 7.4 → « 7,4 » (virgule française, toujours 1 décimale). */
export function fr1(n: number): string {
  return n.toFixed(1).replace('.', ',');
}
function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function plural(n: number, one: string, many: string): string {
  return n > 1 ? many : one;
}
function averageScore(days: Days[]): number {
  return round1(days.reduce((s, d) => s + computeDayScore(d), 0) / days.length);
}

/** Jours « 3 repas remplis » de la fenêtre du Wrap, triés par date croissante. */
export function wrapTrackedDays(days: Days[]): Days[] {
  return days
    .filter((d) => {
      const t = startOfDay(new Date(d.date)).getTime();
      return (
        t >= WRAP_WINDOW_START.getTime() &&
        t < WRAP_WINDOW_END.getTime() &&
        isDayFullyTracked(d)
      );
    })
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
}

/**
 * Retours après une pause : un trou ≥ 7 jours suivi d'une vraie reprise
 * (≥ 5 jours notés dans les 10 jours qui suivent le retour).
 */
function countComebacks(tracked: Days[]): number {
  const times = tracked.map((d) => startOfDay(new Date(d.date)).getTime());
  let n = 0;
  for (let i = 1; i < times.length; i++) {
    if ((times[i] - times[i - 1]) / DAY_MS < 8) continue;
    const until = times[i] + 10 * DAY_MS;
    const resumed = times.filter((t) => t >= times[i] && t < until).length;
    if (resumed >= 5) n++;
  }
  return n;
}

export function computeWrapStats(
  days: Days[],
  bridges: Set<string>,
): WrapStats | null {
  const tracked = wrapTrackedDays(days);
  if (tracked.length < WRAP_MIN_DAYS) return null;

  const inWindow = days.filter((d) => {
    const t = startOfDay(new Date(d.date)).getTime();
    return t >= WRAP_WINDOW_START.getTime() && t < WRAP_WINDOW_END.getTime();
  });
  const windowBridges = new Set(
    [...bridges].filter(
      (k) => k >= ymd(WRAP_WINDOW_START) && k < ymd(WRAP_WINDOW_END),
    ),
  );

  // Meilleur mois — min 5 jours notés dans le mois, et au moins 2 mois candidats
  // (sinon « ton meilleur mois » n'est pas un choix).
  const byMonth = new Map<number, Days[]>();
  for (const d of tracked) {
    const m = new Date(d.date).getUTCMonth();
    byMonth.set(m, [...(byMonth.get(m) ?? []), d]);
  }
  const months = [...byMonth.entries()]
    .filter(([, ds]) => ds.length >= 5)
    .map(([month, ds]) => ({ month, average: averageScore(ds) }))
    .sort((a, b) => b.average - a.average || a.month - b.month);
  const bestMonth = months.length >= 2 ? months[0] : null;

  // Répartition des repas.
  const counts = new Map<Score, number>();
  let meals = 0;
  let eveningHeavy = 0;
  for (const d of tracked) {
    for (const s of [d.morning_score, d.afternoon_score, d.evening_score]) {
      if (!s) continue;
      counts.set(s, (counts.get(s) ?? 0) + 1);
      meals++;
    }
    if (d.evening_score && HEAVY.includes(d.evening_score)) eveningHeavy++;
  }
  const share = (keys: Score[]) =>
    keys.reduce((s, k) => s + (counts.get(k) ?? 0), 0) / meals;
  const repartition: Record<string, number> = {};
  for (const l of LEVELS) {
    repartition[l.wire] = Math.round(((counts.get(l.key) ?? 0) / meals) * 100);
  }

  // Jour de semaine fort/faible — même règle que GET /me/overview
  // (min 3 occurrences, écart ≥ 0,8).
  const byWeekday = new Map<number, Days[]>();
  for (const d of tracked) {
    const w = new Date(d.date).getUTCDay();
    byWeekday.set(w, [...(byWeekday.get(w) ?? []), d]);
  }
  const weekdays = [...byWeekday.entries()]
    .filter(([, ds]) => ds.length >= 3)
    .map(([weekday, ds]) => ({ weekday, average: averageScore(ds) }))
    .sort((a, b) => b.average - a.average);
  const spread =
    weekdays.length >= 2 &&
    weekdays[0].average - weekdays[weekdays.length - 1].average >= 0.8;

  const sessions = tracked.filter(
    (d) => d.sport_level === 'normal' || d.sport_level === 'intense',
  ).length;
  const first = startOfDay(new Date(tracked[0].date)).getTime();
  const span = Math.max(
    1,
    Math.round((WRAP_WINDOW_END.getTime() - first) / DAY_MS),
  );
  const snacks = tracked.filter((d) => d.snack != null);

  return {
    daysTracked: tracked.length,
    longestStreak: recordStreakWithBridges(inWindow, windowBridges),
    average: averageScore(tracked),
    bestMonth,
    repartition,
    lightShare: share(LIGHT),
    heavyShare: share(HEAVY),
    bestWeekday: spread ? weekdays[0] : null,
    worstWeekday: spread ? weekdays[weekdays.length - 1] : null,
    sessions,
    intense: tracked.filter((d) => d.sport_level === 'intense').length,
    active: tracked.filter((d) => d.sport_level === 'active').length,
    rest: tracked.filter((d) => d.sport_level === 'none').length,
    sessionShare: sessions / tracked.length,
    assiduity: Math.min(1, tracked.length / span),
    comebacks: countComebacks(tracked),
    eveningHeavyShare: eveningHeavy / tracked.length,
    snackAverage: snacks.length
      ? snacks.reduce((s, d) => s + (d.snack ?? 0), 0) / snacks.length
      : 0,
    snackNoted: snacks.length,
  };
}

/**
 * Seuils des profils (TUNABLE) — calés sur les données réelles (12/2026) pour
 * que chacun soit « au-dessus de l'ordinaire » et non atteint par tout le monde.
 */
export const PROFILE_THRESHOLDS = {
  plumeLight: 0.45,
  moteurSessions: 0.6,
  phenixComebacks: 2,
  bonVivantHeavy: 0.25,
  /** La note doit tenir malgré les copieux, sinon ce n'est plus un compliment. */
  bonVivantMinAverage: 6.5,
  sageSnack: 0.12,
  metronomeAssiduity: 0.8,
  metronomeStreak: 30,
};

/**
 * Profil de l'année = trait de COMPORTEMENT dominant. Chaque trait est rapporté
 * à son seuil ; le plus fort l'emporte s'il l'atteint (ratio ≥ 1).
 *
 * La régularité (« Le Métronome ») n'est qu'un DERNIER RECOURS : tous les
 * fidèles ont une longue flamme, elle écrasait donc tous les autres traits et
 * tout le monde avait le même profil. Elle reste fêtée dans la story flamme.
 * Sans rien de marqué : « L'Équilibriste ». Tous les profils sont flatteurs.
 */
export function pickProfile(stats: WrapStats): WrapProfileId {
  const t = PROFILE_THRESHOLDS;
  const snackKnown = stats.snackNoted >= stats.daysTracked / 2;
  const ratios: [WrapProfileId, number][] = [
    ['plume', stats.lightShare / t.plumeLight],
    ['moteur', stats.sessionShare / t.moteurSessions],
    ['phenix', stats.comebacks / t.phenixComebacks],
    [
      'bonvivant',
      stats.average >= t.bonVivantMinAverage
        ? stats.heavyShare / t.bonVivantHeavy
        : 0,
    ],
    // Plafonné : un grignotage à 0 ne doit pas écraser un vrai trait.
    [
      'sage',
      snackKnown
        ? Math.min(1.5, t.sageSnack / Math.max(stats.snackAverage, 0.01))
        : 0,
    ],
  ];
  // Tri stable : à égalité, l'ordre de déclaration tranche.
  const [id, ratio] = [...ratios].sort((a, b) => b[1] - a[1])[0];
  if (ratio >= 1) return id;
  const regular =
    stats.assiduity >= t.metronomeAssiduity ||
    stats.longestStreak >= t.metronomeStreak;
  return regular ? 'metronome' : 'equilibriste';
}

function profileCopy(
  id: WrapProfileId,
  stats: WrapStats,
): { emoji: string; title: string; tagline: string } {
  switch (id) {
    case 'metronome':
      return {
        emoji: '⏱️',
        title: 'Le Métronome',
        tagline:
          'Régulier·e comme une horloge. Ta flamme te doit à peu près tout.',
      };
    case 'plume':
      return {
        emoji: '🪶',
        title: 'La Plume',
        tagline: `La légèreté, c'est ta signature : ${Math.round(
          stats.lightShare * 100,
        )} % de repas légers.`,
      };
    case 'moteur':
      return {
        emoji: '🏃',
        title: 'Le Moteur',
        tagline: `${stats.sessions} séances cette année. Le canapé t'en veut encore.`,
      };
    case 'phenix':
      return {
        emoji: '🔥',
        title: 'Le Phénix',
        tagline: `Tu as décroché, puis tu es revenu·e. ${stats.comebacks} fois. C'est ça, tenir.`,
      };
    case 'bonvivant':
      return {
        emoji: '😌',
        title: 'Le Bon Vivant',
        tagline: `${Math.round(
          stats.heavyShare * 100,
        )} % de repas copieux, et ${fr1(stats.average)}/10 de moyenne quand même. Tu sais rattraper le coup.`,
      };
    case 'sage':
      return {
        emoji: '🧘',
        title: 'Le Sage',
        tagline:
          'Le grignotage ? Connais pas, ou presque. Une année sans céder au creux de 16 h.',
      };
    default:
      return {
        emoji: '⚖️',
        title: "L'Équilibriste",
        tagline: 'Ni excès de zèle, ni laisser-aller. Tu tiens ta ligne.',
      };
  }
}

/** Le clin d'œil taquin sous le profil — un petit travers, jamais un reproche. */
function profileWink(stats: WrapStats): string {
  if (stats.worstWeekday) {
    return `…sauf le ${WEEKDAYS[stats.worstWeekday.weekday]}. On ne dira rien.`;
  }
  if (stats.eveningHeavyShare >= 0.4) {
    return '…même si tes soirs pèsent un peu plus lourd que tes matins.';
  }
  if (stats.snackAverage >= 0.5) {
    return '…avec un faible assumé pour le grignotage.';
  }
  return '…et pas une seule calorie comptée. Promesse tenue.';
}

function daysCaption(n: number): string {
  if (n >= 150) return 'Plus tenace que la plupart des résolutions de janvier.';
  if (n >= 60) return 'Sans balance, sans scan. Juste toi et ta journée.';
  return 'Un bon mois mis bout à bout. Ça compte, et ça se voit.';
}
function streakCaption(n: number): string {
  if (n >= 30)
    return "Un mois sans lâcher. La flamme n'en revient toujours pas.";
  if (n >= 14)
    return 'Deux semaines sans un trou. Elle a eu chaud, elle a tenu.';
  if (n >= 7) return "Une semaine pleine, sans un soir d'oubli.";
  return "Courte, mais c'est la tienne. On vise plus long en 2027.";
}
function averageCaption(avg: number): string {
  if (avg >= 8) return 'Une année presque parfaite.';
  if (avg >= 6.5) return 'Une belle année, tout en légèreté.';
  if (avg >= 5) return 'Une année en dents de scie. Et alors ? Tu l’as notée.';
  return 'Année à recadrer. La bonne nouvelle : tu sais exactement où.';
}
function mealsCaption(stats: WrapStats): string {
  if (stats.lightShare >= 0.6)
    return "La légèreté, chez toi, c'est une habitude.";
  if (stats.heavyShare >= 0.35) {
    return 'Quelques écarts, rangés sous le tapis. On ne compte pas, on note.';
  }
  return 'Un équilibre qui tient la route.';
}

/**
 * Fréquence du sport en langage courant (« un jour sur deux ») à partir de la
 * part des jours notés avec une vraie séance. Null si trop rare pour être flatteur.
 */
export function sportFrequency(share: number): string | null {
  if (share >= 0.85) return 'presque tous les jours';
  if (share >= 0.6) return 'deux jours sur trois';
  if (share >= 0.42) return 'un jour sur deux';
  if (share >= 0.29) return 'un jour sur trois';
  if (share >= 0.22) return 'un jour sur quatre';
  if (share >= 0.17) return 'un jour sur cinq';
  return null;
}

export function buildSlides(stats: WrapStats, input: WrapInput): WrapSlide[] {
  const slides: WrapSlide[] = [];
  const name = input.firstName?.trim() || null;
  const profileId = pickProfile(stats);
  const profile = profileCopy(profileId, stats);

  // 1 · Ouverture
  slides.push({
    kind: 'intro',
    theme: 'deep',
    eyebrow: `Foody · ${WRAP_YEAR}`,
    title: name ? `Ton année, ${name}.` : `Ton année ${WRAP_YEAR}.`,
    caption: "Tu l'as posée jour après jour. On te la rend d'un seul coup.",
  });

  // 2 · Jours notés
  slides.push({
    kind: 'number',
    theme: 'cream',
    eyebrow: 'Tes jours notés',
    value: stats.daysTracked,
    unit: 'jours posés dans ton journal',
    caption: daysCaption(stats.daysTracked),
  });

  // 3 · Plus longue flamme (sautée si anecdotique)
  if (stats.longestStreak >= 3) {
    slides.push({
      kind: 'number',
      theme: 'gold',
      eyebrow: 'Ta plus longue flamme',
      emoji: '🔥',
      value: stats.longestStreak,
      unit: "jours d'affilée",
      caption: streakCaption(stats.longestStreak),
    });
  }

  // 4 · Note moyenne (+ meilleur mois s'il y a vraiment un choix)
  if (stats.bestMonth) {
    slides.push({
      kind: 'pair',
      theme: 'olive',
      eyebrow: "Ta note de l'année",
      pair: [
        { label: 'Ta moyenne', value: fr1(stats.average), sub: 'sur 10' },
        {
          label: 'Ton meilleur mois',
          value: MONTHS[stats.bestMonth.month],
          sub: `${fr1(stats.bestMonth.average)} de moyenne`,
        },
      ],
      caption: averageCaption(stats.average),
    });
  } else {
    slides.push({
      kind: 'number',
      theme: 'olive',
      eyebrow: "Ta note de l'année",
      value: stats.average,
      decimals: 1,
      unit: 'sur 10, en moyenne',
      caption: averageCaption(stats.average),
    });
  }

  // 5 · Repas
  slides.push({
    kind: 'bars',
    theme: 'cream',
    eyebrow: 'Tes repas',
    title: `${Math.round(stats.lightShare * 100)} % de repas légers`,
    bars: LEVELS.map((l) => ({
      label: l.label,
      emoji: l.emoji,
      pct: stats.repartition[l.wire] ?? 0,
    })),
    caption: mealsCaption(stats),
  });

  // 6 · Jour fort / jour faible
  if (stats.bestWeekday && stats.worstWeekday) {
    slides.push({
      kind: 'pair',
      theme: 'deep',
      eyebrow: 'Ta semaine type',
      pair: [
        {
          label: 'Ton jour fort',
          value: capitalize(WEEKDAYS[stats.bestWeekday.weekday]),
          sub: `${fr1(stats.bestWeekday.average)} de moyenne`,
        },
        {
          label: 'Ton jour faible',
          value: capitalize(WEEKDAYS[stats.worstWeekday.weekday]),
          sub: `${fr1(stats.worstWeekday.average)} de moyenne`,
        },
      ],
      caption: `Le ${WEEKDAYS[stats.worstWeekday.weekday]}, on range ça sous le tapis.`,
    });
  }

  // 7 · Effort
  const effort = [
    {
      n: stats.sessions,
      emoji: '🏃',
      label: plural(stats.sessions, 'séance de sport', 'séances de sport'),
    },
    {
      n: stats.intense,
      emoji: '🔥',
      label: plural(stats.intense, 'grosse séance', 'grosses séances'),
    },
    {
      n: stats.active,
      emoji: '🚶',
      label: plural(stats.active, 'journée active', 'journées actives'),
    },
    {
      n: stats.rest,
      emoji: '🌿',
      label: plural(
        stats.rest,
        'jour de repos assumé',
        'jours de repos assumés',
      ),
    },
  ].filter((e) => e.n > 0);
  if (effort.length > 0) {
    const frequency = sportFrequency(stats.sessionShare);
    slides.push({
      kind: 'list',
      theme: 'olive',
      eyebrow: 'Ton effort',
      title: frequency
        ? `Du sport ${frequency}.`
        : stats.sessions > 0
          ? `Tu as bougé ${stats.sessions} fois.`
          : 'Une année au calme.',
      items: effort.map((e) => ({
        emoji: e.emoji,
        value: String(e.n),
        label: e.label,
      })),
      caption: frequency
        ? `${stats.sessions} séances sur ${stats.daysTracked} jours notés. Franchement, pas mal.`
        : stats.sessions > 0
          ? 'Le repos compte aussi. Tu l’as noté, c’est déjà ça.'
          : 'Le repos est une vraie réponse. 2027 a des baskets, si jamais.',
    });
  }

  // 8 · Exploits
  const exploits = [
    {
      n: input.challengesWon,
      emoji: '🎯',
      label: plural(
        input.challengesWon,
        'défi de la semaine gagné',
        'défis de la semaine gagnés',
      ),
    },
    {
      n: input.monthlyBadges,
      emoji: '🏅',
      label: plural(
        input.monthlyBadges,
        'badge du mois décroché',
        'badges du mois décrochés',
      ),
    },
    {
      n: input.achievements,
      emoji: '⭐',
      label: plural(
        input.achievements,
        'accomplissement débloqué',
        'accomplissements débloqués',
      ),
    },
    {
      n: input.coinsEarned,
      emoji: '🪙',
      label: plural(input.coinsEarned, 'pièce gagnée', 'pièces gagnées'),
    },
  ].filter((e) => e.n > 0);
  if (exploits.length > 0) {
    slides.push({
      kind: 'list',
      theme: 'gold',
      eyebrow: 'Tes exploits',
      title: "Tu n'as pas fait que noter.",
      items: exploits.map((e) => ({
        emoji: e.emoji,
        value: String(e.n),
        label: e.label,
      })),
      caption: 'Tout ça sans compter une seule calorie.',
    });
  }

  // 9 · Profil de l'année
  slides.push({
    kind: 'profile',
    theme: 'deep',
    eyebrow: `Ton profil ${WRAP_YEAR}`,
    emoji: profile.emoji,
    title: profile.title,
    caption: profile.tagline,
    wink: profileWink(stats),
  });

  // 10 · Carte finale
  slides.push({
    kind: 'summary',
    theme: 'cream',
    eyebrow: name ? `${name} · ${WRAP_YEAR}` : `Mon année ${WRAP_YEAR}`,
    emoji: profile.emoji,
    title: profile.title,
    items: [
      { emoji: '📓', value: String(stats.daysTracked), label: 'jours notés' },
      {
        emoji: '🔥',
        value: String(stats.longestStreak),
        label: 'plus longue flamme',
      },
      { emoji: '🎯', value: fr1(stats.average), label: 'note moyenne' },
      input.challengesWon > 0
        ? {
            emoji: '🏆',
            value: String(input.challengesWon),
            label: plural(input.challengesWon, 'défi gagné', 'défis gagnés'),
          }
        : {
            emoji: '🏃',
            value: String(stats.sessions),
            label: plural(stats.sessions, 'séance', 'séances'),
          },
    ],
    badge: {
      id: WRAP_BADGE.id,
      title: WRAP_BADGE.title,
      emoji: WRAP_BADGE.emoji,
    },
    caption: 'Cap sur 2027. La flamme, elle, est partante.',
  });

  return slides;
}

/** Null = pas assez de jours notés (inéligible). */
export function computeWrap(input: WrapInput): WrapPayload | null {
  const stats = computeWrapStats(input.days, input.bridges);
  if (!stats) return null;
  return {
    year: WRAP_YEAR,
    profileId: pickProfile(stats),
    slides: buildSlides(stats, input),
  };
}
