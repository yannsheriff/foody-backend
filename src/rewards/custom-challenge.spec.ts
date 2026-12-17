import { Days, WeeklyChallenge } from '@prisma/client';
import {
  buildCustomBuilder,
  challengeDefFor,
  customFlavor,
  customRating,
  CUSTOM_FAMILIES,
  CUSTOM_TIGHT_BONUS,
  parseCustomId,
} from './custom-challenge';
import { computeElo } from './elo.progress';
import { RewardsService } from './rewards.service';
import { weekBounds } from './weekly.progress';
import { weeklyById } from './weekly-catalog.constants';

const NOW = new Date(Date.UTC(2026, 6, 22, 10)); // mercredi 22 juil. 2026
const WEEK = weekBounds(NOW);
const DAY = 86_400_000;

let nextId = 1;
function mkDay(over: Partial<Days> & { date: Date }): Days {
  return {
    id: nextId++,
    user_id: 1,
    morning_score: 'normal',
    afternoon_score: 'normal',
    evening_score: 'normal',
    snack: 0,
    sport: false,
    sport_level: null,
    sport_type: null,
    meals_completed_at: null,
    cheat_slot: null,
    ...over,
  } as Days;
}
function dayOfWeek(offset: number): Date {
  return new Date(WEEK.weekStart.getTime() + offset * DAY + 12 * 3_600_000);
}
function mkWeekly(over: Partial<WeeklyChallenge>): WeeklyChallenge {
  return {
    id: nextId++,
    user_id: 1,
    iso_week: WEEK.isoWeek,
    week_start: WEEK.weekStart,
    week_end: WEEK.weekEnd,
    challenge_id: 'custom:soir:leger',
    flavor: 'accessible',
    target: 2,
    status: 'active',
    started_at: NOW,
    resolved_at: null,
    reward_points: null,
    ...over,
  } as WeeklyChallenge;
}
function mkService(opts: { days?: Days[]; weekly?: WeeklyChallenge[] }) {
  const weekly = opts.weekly ?? [];
  const prisma = {
    user: { findUnique: jest.fn().mockResolvedValue({ id: 1 }) },
    days: { findMany: jest.fn().mockResolvedValue(opts.days ?? []) },
    weeklyChallenge: {
      findMany: jest.fn().mockResolvedValue(weekly),
      create: jest.fn().mockImplementation(({ data }) =>
        Promise.resolve({
          id: 9000,
          status: 'active',
          started_at: NOW,
          resolved_at: null,
          reward_points: null,
          ...data,
        }),
      ),
      update: jest.fn().mockImplementation(({ where, data }) =>
        Promise.resolve({
          ...weekly.find((w) => w.id === where.id),
          ...data,
        }),
      ),
    },
    userBadge: {
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve(data)),
    },
  };
  return { service: new RewardsService(prisma as never), prisma };
}

describe('défi sur mesure · difficulté', () => {
  it('reprend le rating du catalogue là où la combinaison y existe', () => {
    const cases: [string, number, string][] = [
      ['custom:soir:leger', 3, 'w-soir-3'],
      ['custom:soir:leger', 7, 'w-soir-7'],
      ['custom:matin:leger', 5, 'w-matin-5'],
      ['custom:midi:leger', 3, 'w-midi-3'],
      ['custom:sport:normal', 3, 'w-sport-3'],
      ['custom:sport:intense', 2, 'w-intense-2'],
      ['custom:note:7', 5, 'w-note-7-5'],
      ['custom:note:8', 3, 'w-note-8-3'],
    ];
    for (const [id, days, catalogId] of cases) {
      const { level } = parseCustomId(id)!;
      expect(customRating(level, days, 7)).toBe(weeklyById(catalogId)!.rating);
    }
  });

  it('monte avec le nombre de jours, pour chaque famille et niveau', () => {
    for (const family of CUSTOM_FAMILIES) {
      for (const level of family.levels) {
        for (let d = 2; d <= 7; d++) {
          expect(customRating(level, d, 7)).toBeGreaterThanOrEqual(
            customRating(level, d - 1, 7),
          );
        }
      }
    }
  });

  it('choisi tard, N jours sur ceux qui restent vaut plus cher — sans excès', () => {
    const { level } = parseCustomId('custom:soir:leger')!;
    const full = customRating(level, 2, 7);
    expect(customRating(level, 2, 4)).toBeGreaterThan(full);
    expect(customRating(level, 2, 2)).toBe(full + CUSTOM_TIGHT_BONUS);
    // Un seul dîner léger le dimanche ne devient pas un défi de haut de catalogue.
    expect(customRating(level, 1, 1)).toBeLessThan(customRating(level, 3, 7));
  });

  it('cran : relatif au niveau, avec planchers absolus', () => {
    // Débutant (ELO 1000) : les planchers absolus font foi.
    expect(customFlavor(1000, 1000)).toBe('free');
    expect(customFlavor(1050, 1000)).toBe('accessible');
    expect(customFlavor(1300, 1000)).toBe('accessible');
    expect(customFlavor(1350, 1000)).toBe('ambitious');
    // Confirmé (ELO 1500) : les bandes relatives prennent le relais.
    expect(customFlavor(1300, 1500)).toBe('free');
    expect(customFlavor(1350, 1500)).toBe('accessible');
    expect(customFlavor(1575, 1500)).toBe('ambitious');
  });

  it('débutant, semaine pleine : 1 jour ne rapporte rien, 3 dîners = ambitieux', () => {
    const flavor = (id: string, days: number) =>
      customFlavor(customRating(parseCustomId(id)!.level, days, 7), 1000);
    expect(flavor('custom:note:7', 1)).toBe('free');
    expect(flavor('custom:soir:leger', 1)).toBe('free');
    expect(flavor('custom:sport:active', 2)).toBe('free');
    expect(flavor('custom:soir:leger', 2)).toBe('accessible');
    expect(flavor('custom:matin:leger', 3)).toBe('accessible');
    expect(flavor('custom:soir:leger', 3)).toBe('ambitious');
    expect(flavor('custom:note:8', 3)).toBe('ambitious');
  });
});

describe('défi sur mesure · prédicats', () => {
  it('très léger exige le très léger sur le créneau visé', () => {
    const def = challengeDefFor('custom:soir:tres-leger', 3)!;
    expect(
      def.qualifies!(mkDay({ date: NOW, evening_score: 'tresLeger' })),
    ).toBe(true);
    expect(def.qualifies!(mkDay({ date: NOW, evening_score: 'leger' }))).toBe(
      false,
    );
    expect(
      def.qualifies!(mkDay({ date: NOW, morning_score: 'tresLeger' })),
    ).toBe(false);
  });

  it('« j’ai bougé » accepte active et au-dessus, pas le repos', () => {
    const def = challengeDefFor('custom:sport:active', 3)!;
    expect(def.qualifies!(mkDay({ date: NOW, sport_level: 'active' }))).toBe(
      true,
    );
    expect(def.qualifies!(mkDay({ date: NOW, sport_level: 'intense' }))).toBe(
      true,
    );
    expect(def.qualifies!(mkDay({ date: NOW, sport_level: 'none' }))).toBe(
      false,
    );
  });

  it('titre accordé au nombre de jours ; id inconnu → undefined', () => {
    expect(challengeDefFor('custom:soir:leger', 1)!.title).toBe(
      '1 dîner léger cette semaine',
    );
    expect(challengeDefFor('custom:soir:leger', 4)!.title).toBe(
      '4 dîners légers cette semaine',
    );
    expect(challengeDefFor('custom:nope:leger', 3)).toBeUndefined();
    expect(challengeDefFor('custom:note:6', 3)).toBeUndefined();
  });
});

describe('défi sur mesure · constructeur', () => {
  it('sert toutes les combinaisons jusqu’aux jours restants', () => {
    const b = buildCustomBuilder(1000, 5);
    expect(b.maxDays).toBe(5);
    expect(b.categories.map((c) => c.id)).toEqual(['repas', 'sport', 'note']);
    const repas = b.categories[0];
    expect(repas.slots!.map((s) => s.id)).toEqual(['matin', 'midi', 'soir']);
    expect(repas.variants).toHaveLength(3 * 2 * 5);
    expect(b.categories[1].slots).toBeNull();
    expect(b.categories[1].variants).toHaveLength(3 * 5);
    expect(Math.max(...repas.variants.map((v) => v.days))).toBe(5);
  });

  it('la récompense suit le cran (0 pt / 0 🪙 quand trop facile)', () => {
    const b = buildCustomBuilder(1500, 7);
    for (const v of b.categories.flatMap((c) => c.variants)) {
      const expected = {
        free: [0, 0],
        accessible: [5, 15],
        ambitious: [10, 25],
      }[v.flavor];
      expect([v.rewardPoints, v.rewardCoins]).toEqual(expected);
    }
    const easy = b.categories[2].variants.find(
      (v) => v.level === '7' && v.days === 1,
    )!;
    expect(easy.flavor).toBe('free');
  });
});

describe('RewardsService · défi sur mesure', () => {
  it('GET /me/rewards sert le constructeur tant que rien n’est choisi', async () => {
    const { service } = mkService({});
    const r = await service.getRewards(1, NOW);
    expect(r.week.offers).toHaveLength(2);
    expect(r.week.custom!.maxDays).toBe(5); // mercredi → dimanche
  });

  it('crée le défi, cran figé selon la difficulté', async () => {
    const { service, prisma } = mkService({});
    const c = await service.createCustomWeekly(1, 'custom:soir:leger', 3, NOW);
    expect(prisma.weeklyChallenge.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        challenge_id: 'custom:soir:leger',
        target: 3,
        flavor: 'ambitious', // 3 dîners sur 5 jours restants, ELO 1000
      }),
    });
    expect(c).toMatchObject({
      id: 'custom:soir:leger',
      title: '3 dîners légers cette semaine',
      custom: true,
      target: 3,
      prog: 0,
      rewardPoints: 10,
      kindId: 'soir-leger',
    });
  });

  it('trop facile : accepté, mais sans récompense', async () => {
    const { service } = mkService({});
    const c = await service.createCustomWeekly(
      1,
      'custom:sport:active',
      1,
      NOW,
    );
    expect(c.flavor).toBe('free');
    expect(c.rewardPoints).toBe(0);
  });

  it('refuse un id inconnu, trop de jours, ou une semaine déjà prise', async () => {
    const { service } = mkService({});
    await expect(
      service.createCustomWeekly(1, 'custom:soir:nope', 3, NOW),
    ).rejects.toThrow('inconnu');
    await expect(
      service.createCustomWeekly(1, 'custom:soir:leger', 6, NOW),
    ).rejects.toThrow('Il ne reste que 5 jours');
    const taken = mkService({ weekly: [mkWeekly({})] });
    await expect(
      taken.service.createCustomWeekly(1, 'custom:soir:leger', 2, NOW),
    ).rejects.toThrow('déjà choisi');
  });

  it('ne compte que les jours à partir de la création', async () => {
    // Lundi + mardi déjà légers, défi créé mercredi : ils ne comptent pas.
    const days = [0, 1].map((o) =>
      mkDay({ date: dayOfWeek(o), evening_score: 'leger' }),
    );
    const { service, prisma } = mkService({ days, weekly: [mkWeekly({})] });
    const r = await service.getRewards(1, NOW);
    expect(r.week.challenge).toMatchObject({ prog: 0, status: 'active' });
    expect(r.week.custom).toBeNull();
    expect(prisma.weeklyChallenge.update).not.toHaveBeenCalled();
  });

  it('victoire anticipée dès l’objectif atteint ; un « free » crédite 0 point', async () => {
    const days = [2, 3].map((o) =>
      mkDay({ date: dayOfWeek(o), evening_score: 'tresLeger' }),
    );
    const later = new Date(dayOfWeek(3).getTime() + 3_600_000);
    const paid = mkService({ days, weekly: [mkWeekly({})] });
    await paid.service.getRewards(1, later);
    expect(paid.prisma.weeklyChallenge.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'won', reward_points: 5 }),
      }),
    );
    const free = mkService({ days, weekly: [mkWeekly({ flavor: 'free' })] });
    await free.service.getRewards(1, later);
    expect(free.prisma.weeklyChallenge.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'won', reward_points: 0 }),
      }),
    );
  });
});

describe('ELO · défi sur mesure', () => {
  const last = weekBounds(new Date(WEEK.weekStart.getTime() - 1));
  const past = (over: Partial<WeeklyChallenge>) =>
    mkWeekly({
      iso_week: last.isoWeek,
      week_start: last.weekStart,
      week_end: last.weekEnd,
      started_at: last.weekStart,
      ...over,
    });

  it('un « free » est neutre, gagné comme perdu', () => {
    expect(computeElo([past({ flavor: 'free', status: 'won' })], NOW)).toBe(
      1000,
    );
    expect(computeElo([past({ flavor: 'free', status: 'lost' })], NOW)).toBe(
      1000,
    );
  });

  it('gagné : plancher au rating battu, borné à elo + 150', () => {
    // soir léger ×7 = 1850 : sans borne, un débutant sauterait à 1850.
    const won = past({ flavor: 'ambitious', status: 'won', target: 7 });
    expect(computeElo([won], NOW)).toBe(1150);
    // soir léger ×2 = 1150 → plancher 1150 (> 1000 + 25).
    const small = past({ flavor: 'accessible', status: 'won', target: 2 });
    expect(computeElo([small], NOW)).toBe(1150);
  });
});
