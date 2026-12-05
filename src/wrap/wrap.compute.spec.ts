import { Days } from '@prisma/client';
import {
  buildSlides,
  computeWrap,
  computeWrapStats,
  pickProfile,
  sportFrequency,
  WrapInput,
  WrapStats,
} from './wrap.compute';
import { WRAP_BADGE, WRAP_MIN_DAYS } from './wrap.constants';

let nextId = 1;
function mkDay(dayOfYear: number, over: Partial<Days> = {}): Days {
  return {
    id: nextId++,
    user_id: 1,
    date: new Date(Date.UTC(2026, 0, dayOfYear, 12)),
    morning_score: 'leger',
    afternoon_score: 'normal',
    evening_score: 'leger',
    snack: 0,
    sport: false,
    sport_level: 'none',
    sport_type: null,
    meals_completed_at: null,
    cheat_slot: null,
    ...over,
  } as Days;
}
/** n jours consécutifs à partir du jour `from` de l'année. */
function run(from: number, n: number, over: Partial<Days> = {}): Days[] {
  return Array.from({ length: n }, (_, i) => mkDay(from + i, over));
}
function input(days: Days[], over: Partial<WrapInput> = {}): WrapInput {
  return {
    days,
    bridges: new Set(),
    firstName: 'Yann',
    challengesWon: 0,
    coinsEarned: 0,
    monthlyBadges: 0,
    achievements: 0,
    ...over,
  };
}
function stats(days: Days[]): WrapStats {
  const s = computeWrapStats(days, new Set());
  if (!s) throw new Error('inéligible');
  return s;
}

describe('Wrap — éligibilité', () => {
  it(`inéligible sous ${WRAP_MIN_DAYS} jours notés`, () => {
    expect(computeWrap(input(run(150, WRAP_MIN_DAYS - 1)))).toBeNull();
  });

  it(`éligible à ${WRAP_MIN_DAYS} jours notés`, () => {
    expect(computeWrap(input(run(150, WRAP_MIN_DAYS)))).not.toBeNull();
  });

  it('ignore les jours incomplets et ceux hors fenêtre (≥ 15 décembre)', () => {
    const days = [
      ...run(150, 29),
      mkDay(200, { evening_score: null }), // incomplet
      mkDay(349), // 15 décembre → hors fenêtre
      mkDay(350),
    ];
    expect(computeWrap(input(days))).toBeNull();
  });
});

describe('Wrap — stats', () => {
  it('compte les jours, la flamme, la moyenne et la répartition', () => {
    // 2 légers + 1 normal + repos + 0 grignotage = 2,25×2 + 1,5 + 2 = 8
    const s = stats(run(150, 40));
    expect(s.daysTracked).toBe(40);
    expect(s.longestStreak).toBe(40);
    expect(s.average).toBe(8);
    expect(s.repartition).toMatchObject({ leger: 67, normal: 33 });
    expect(s.lightShare).toBeCloseTo(2 / 3);
  });

  it('un gel de flamme raccorde la plus longue série', () => {
    const days = [...run(150, 20), ...run(171, 20)]; // trou le jour 170
    expect(stats(days).longestStreak).toBe(20);
    const bridged = computeWrapStats(days, new Set(['2026-06-19']));
    expect(bridged?.longestStreak).toBe(41);
  });

  it('meilleur mois : seulement s’il y a au moins deux mois candidats', () => {
    expect(stats(run(152, 30)).bestMonth).toBeNull(); // juin seul
    const days = [
      ...run(152, 30, { morning_score: 'copieux' }), // juin, plus lourd
      ...run(182, 31), // juillet
    ];
    expect(stats(days).bestMonth?.month).toBe(6); // juillet (index 0 = janvier)
  });

  it('séances, journées actives et repos sont comptés séparément', () => {
    const days = [
      ...run(150, 10, { sport_level: 'normal' }),
      ...run(160, 5, { sport_level: 'intense' }),
      ...run(165, 8, { sport_level: 'active' }),
      ...run(173, 12, { sport_level: 'none' }),
    ];
    const s = stats(days);
    expect(s.sessions).toBe(15);
    expect(s.intense).toBe(5);
    expect(s.active).toBe(8); // « j'ai bougé » n'est pas une séance
    expect(s.rest).toBe(12);
  });
});

describe('Wrap — profil de l’année', () => {
  const base: WrapStats = {
    daysTracked: 60,
    longestStreak: 5,
    average: 6.5,
    bestMonth: null,
    repartition: {},
    lightShare: 0.3,
    heavyShare: 0.2,
    bestWeekday: null,
    worstWeekday: null,
    sessions: 5,
    intense: 0,
    active: 0,
    rest: 0,
    sessionShare: 0.1,
    assiduity: 0.3,
    comebacks: 0,
    eveningHeavyShare: 0,
    snackAverage: 0,
    snackNoted: 0,
  };

  it('aucun trait au-dessus de son seuil → L’Équilibriste', () => {
    expect(pickProfile(base)).toBe('equilibriste');
  });
  it('assiduité ou longue flamme → Le Métronome', () => {
    expect(pickProfile({ ...base, assiduity: 0.9 })).toBe('metronome');
    expect(pickProfile({ ...base, longestStreak: 35 })).toBe('metronome');
  });
  it('repas légers dominants → La Plume', () => {
    expect(pickProfile({ ...base, lightShare: 0.5 })).toBe('plume');
  });
  it('beaucoup de séances → Le Moteur', () => {
    expect(pickProfile({ ...base, sessionShare: 0.65 })).toBe('moteur');
  });
  it('retours après des pauses → Le Phénix', () => {
    expect(pickProfile({ ...base, comebacks: 2 })).toBe('phenix');
  });
  it('le trait le plus marqué l’emporte', () => {
    // plume 0,5/0,45 = 1,1 · moteur 0,9/0,6 = 1,5
    expect(pickProfile({ ...base, lightShare: 0.5, sessionShare: 0.9 })).toBe(
      'moteur',
    );
  });
  it('la régularité ne gagne qu’en dernier recours', () => {
    // Une flamme de 190 jours n'écrase plus un vrai trait de comportement.
    const faithful = { ...base, assiduity: 0.95, longestStreak: 190 };
    expect(pickProfile(faithful)).toBe('metronome');
    expect(pickProfile({ ...faithful, sessionShare: 0.89 })).toBe('moteur');
  });
  it('des copieux mais une note qui tient → Le Bon Vivant', () => {
    const heavy = { ...base, heavyShare: 0.26, average: 7 };
    expect(pickProfile(heavy)).toBe('bonvivant');
    // Note qui ne tient pas : ce n'est plus un compliment.
    expect(pickProfile({ ...heavy, average: 5 })).toBe('equilibriste');
  });
  it('presque pas de grignotage → Le Sage (si le grignotage est noté)', () => {
    const calm = { ...base, daysTracked: 40, snackAverage: 0.05 };
    expect(pickProfile({ ...calm, snackNoted: 40 })).toBe('sage');
    expect(pickProfile({ ...calm, snackNoted: 3 })).toBe('equilibriste');
    // Plafonné : un vrai trait marqué passe devant.
    expect(
      pickProfile({
        ...calm,
        snackNoted: 40,
        snackAverage: 0,
        sessionShare: 1,
      }),
    ).toBe('moteur');
  });

  it('détecte les retours après une pause ≥ 7 jours', () => {
    const days = [...run(100, 12), ...run(125, 10), ...run(150, 10)];
    expect(stats(days).comebacks).toBe(2);
  });
});

describe('Wrap — stories', () => {
  it('ouvre par l’intro, finit par profil puis carte finale avec le badge', () => {
    const wrap = computeWrap(input(run(150, 40), { challengesWon: 3 }))!;
    const kinds = wrap.slides.map((s) => s.kind);
    expect(kinds[0]).toBe('intro');
    expect(kinds.slice(-2)).toEqual(['profile', 'summary']);
    expect(wrap.slides[0].title).toBe('Ton année, Yann.');
    const summary = wrap.slides[wrap.slides.length - 1];
    expect(summary.badge?.id).toBe(WRAP_BADGE.id);
    expect(summary.items).toHaveLength(4);
  });

  it('saute les stories sans matière', () => {
    const s = stats(run(150, 30, { sport_level: null }));
    const slides = buildSlides(s, input([], { firstName: null }));
    const eyebrows = slides.map((x) => x.eyebrow);
    expect(eyebrows).not.toContain('Ton effort'); // aucun sport renseigné
    expect(eyebrows).not.toContain('Tes exploits'); // rien gagné
    expect(eyebrows).not.toContain('Ta semaine type'); // pas d’écart net
    expect(slides[0].title).toBe('Ton année 2026.');
  });

  it('le clin d’œil cite le jour faible quand il existe', () => {
    // Dimanches lourds sur 8 semaines → jour faible = dimanche.
    const days = run(152, 56).map((d) =>
      new Date(d.date).getUTCDay() === 0
        ? { ...d, morning_score: 'tresCopieux', evening_score: 'tresCopieux' }
        : d,
    ) as Days[];
    const wrap = computeWrap(input(days))!;
    const profile = wrap.slides.find((s) => s.kind === 'profile')!;
    expect(profile.wink).toBe('…sauf le dimanche. On ne dira rien.');
  });

  it('effort : la fréquence du sport est dite en clair', () => {
    // 106 séances sur 196 jours notés → « un jour sur deux »
    const days = [
      ...run(100, 106, { sport_level: 'normal' }),
      ...run(206, 90, { sport_level: 'none' }),
    ];
    const effort = computeWrap(input(days))!.slides.find(
      (s) => s.eyebrow === 'Ton effort',
    )!;
    expect(effort.title).toBe('Du sport un jour sur deux.');
    expect(effort.caption).toBe(
      '106 séances sur 196 jours notés. Franchement, pas mal.',
    );
    expect(sportFrequency(0.9)).toBe('presque tous les jours');
    expect(sportFrequency(0.33)).toBe('un jour sur trois');
    expect(sportFrequency(0.1)).toBeNull();
  });

  it('accords : singulier à 1', () => {
    const wrap = computeWrap(input(run(150, 40), { challengesWon: 1 }))!;
    const exploits = wrap.slides.find((s) => s.eyebrow === 'Tes exploits')!;
    expect(exploits.items?.[0].label).toBe('défi de la semaine gagné');
  });
});
