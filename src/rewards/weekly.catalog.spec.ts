import { Days } from '@prisma/client';
import {
  descriptionForTarget,
  titleForTarget,
  WEEKLY_CATALOG,
  WeeklyChallengeDef,
  weeklyById,
} from './weekly-catalog.constants';
import { resolveWeekly, weekBounds } from './weekly.progress';

const WEEK = weekBounds(new Date(Date.UTC(2026, 6, 22)));
let nextId = 1;

function baseDay(date: Date): Days {
  return {
    id: nextId++,
    user_id: 1,
    morning_score: 'leger',
    afternoon_score: 'normal',
    evening_score: 'leger',
    snack: 0,
    sport: false,
    sport_level: null,
    sport_type: null,
    meals_completed_at: null,
    date,
  } as Days;
}

// A day crafted to qualify for `def`.
function qualifyingDay(def: WeeklyChallengeDef, date: Date): Days {
  const d = baseDay(date);
  switch (def.kind) {
    case 'sport':
    case 'sport-intense':
      d.sport_level = 'intense';
      break;
    case 'midi-leger':
      d.afternoon_score = 'leger';
      break;
    case 'tres-leger':
      d.morning_score = 'tresLeger';
      break;
    case 'note':
      // tresLeger×3 + intense + no snack → 10/10, clears any minScore
      d.morning_score = 'tresLeger';
      d.afternoon_score = 'tresLeger';
      d.evening_score = 'tresLeger';
      d.sport_level = 'intense';
      break;
    case 'soir-leger':
      d.evening_score = 'leger';
      break;
    case 'parfait':
    case 'combo':
      // parfait : base (leger/normal/leger, snack 0) + sport ; combo : sport + dîner léger (base)
      d.sport_level = 'intense';
      break;
    case 'volume':
      d.morning_score = 'leger';
      d.afternoon_score = 'leger';
      d.evening_score = 'leger';
      break;
    // saisie / copieux / grignotage / weekend qualify with the base day
  }
  return d;
}

describe('WEEKLY_CATALOG · integrity', () => {
  it('has unique ids', () => {
    const ids = WEEKLY_CATALOG.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('has coherent params', () => {
    for (const c of WEEKLY_CATALOG) {
      expect(c.total).toBeGreaterThanOrEqual(1);
      expect(c.rating).toBeGreaterThanOrEqual(900);
      expect(c.rating).toBeLessThanOrEqual(2000);
      expect(c.kindLabel.length).toBeGreaterThan(0);
      // minScore only where it makes sense
      if (c.minScore != null) expect(['note', 'weekend']).toContain(c.kind);
    }
  });
});

describe('WEEKLY_CATALOG · every entry is completable and non-trivial', () => {
  for (const def of WEEKLY_CATALOG) {
    it(`${def.id} completes with a full qualifying week`, () => {
      const days = [0, 1, 2, 3, 4, 5, 6].map((o) =>
        qualifyingDay(
          def,
          new Date(WEEK.weekStart.getTime() + o * 86_400_000 + 12 * 3_600_000),
        ),
      );
      expect(
        resolveWeekly(def, def.total, days, WEEK.weekStart, WEEK.weekEnd).won,
      ).toBe(true);
    });

    it(`${def.id} is not free (empty week fails)`, () => {
      expect(
        resolveWeekly(def, def.total, [], WEEK.weekStart, WEEK.weekEnd).won,
      ).toBe(false);
    });
  }
});

describe('titleForTarget · le titre suit l’objectif proraté', () => {
  it('rend le titre canonique quand target = total', () => {
    for (const def of WEEKLY_CATALOG) {
      expect(titleForTarget(def, def.total)).toBe(def.title);
      expect(descriptionForTarget(def, def.total)).toBe(
        def.description ?? null,
      );
    }
  });

  it('cite l’objectif proraté (jamais le total du catalogue)', () => {
    for (const def of WEEKLY_CATALOG) {
      if (def.kind === 'weekend') continue; // non prorable
      for (let target = 1; target < def.total; target++) {
        const title = titleForTarget(def, target);
        // Le compte affiché est celui de l'objectif figé…
        if (!(def.kind === 'parfait' && target === 1)) {
          expect(title).toContain(String(target));
        }
        // …et le total canonique n'y traîne plus (hors « 3 repas » de saisie
        // et le seuil de note, qui ne sont pas des comptes de jours).
        const stripped = title
          .replace('Saisir tes 3 repas', '')
          .replace(/\d+\+/, '');
        expect(stripped).not.toContain(String(def.total));
      }
    }
  });

  it('accorde le singulier', () => {
    const soir = weeklyById('w-soir-2')!;
    expect(titleForTarget(soir, 1)).toBe('1 dîner léger cette semaine');
    const sport = weeklyById('w-sport-2')!;
    expect(titleForTarget(sport, 1)).toBe('1 séance de sport cette semaine');
  });
});

describe('weeklyById', () => {
  it('resolves known ids and rejects unknown', () => {
    expect(weeklyById('w-saisie-5')?.total).toBe(5);
    expect(weeklyById('nope')).toBeUndefined();
  });
});
