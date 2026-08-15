import { WeeklyChallenge } from '@prisma/client';
import { computeElo, ELO_MAX, ELO_MIN, ELO_START } from './elo.progress';
import { weekBounds } from './weekly.progress';

// NOW : mercredi 23 juillet 2026 — la semaine courante (W30) ne compte jamais.
const NOW = new Date(Date.UTC(2026, 6, 23, 12));

/** La semaine qui a commencé `weeksAgo` semaines avant celle de NOW. */
function weekAt(weeksAgo: number) {
  const { weekStart } = weekBounds(NOW);
  return weekBounds(new Date(weekStart.getTime() - weeksAgo * 7 * 86_400_000));
}

let nextId = 1;
function mkWeekly(
  weeksAgo: number,
  status: 'won' | 'lost' | 'active',
  flavor: 'accessible' | 'ambitious' = 'accessible',
  // w-saisie-3 (rating 1000) par défaut : plancher neutre, les gains purs.
  challengeId = 'w-saisie-3',
): WeeklyChallenge {
  const { weekStart, weekEnd, isoWeek } = weekAt(weeksAgo);
  return {
    id: nextId++,
    user_id: 1,
    iso_week: isoWeek,
    week_start: weekStart,
    week_end: weekEnd,
    challenge_id: challengeId,
    flavor,
    target: 3,
    status,
    started_at: weekStart,
    resolved_at: null,
    reward_points: null,
  } as WeeklyChallenge;
}

describe('computeElo — « toujours faisable » (montée lente, descente rapide)', () => {
  it('sans historique : départ au plancher', () => {
    expect(computeElo([], NOW)).toBe(ELO_START);
  });

  it('victoire accessible +25, ambitieuse +50', () => {
    expect(computeElo([mkWeekly(1, 'won')], NOW)).toBe(1025);
    expect(computeElo([mkWeekly(1, 'won', 'ambitious')], NOW)).toBe(1050);
  });

  it('un échec redescend de −50 (jamais sous le plancher)', () => {
    // 3 victoires puis 1 échec : 1000 +25 +25 +25 −50 = 1025
    const weekly = [
      mkWeekly(4, 'won'),
      mkWeekly(3, 'won'),
      mkWeekly(2, 'won'),
      mkWeekly(1, 'lost'),
    ];
    expect(computeElo(weekly, NOW)).toBe(1025);
    // Échec direct au plancher : clamp à 1000.
    expect(computeElo([mkWeekly(1, 'lost')], NOW)).toBe(ELO_MIN);
  });

  it('une semaine sans défi choisi érode de −25', () => {
    // W-3 gagnée, W-2 sautée, W-1 gagnée : 1000 +25 −25 +25 = 1025
    const weekly = [mkWeekly(3, 'won'), mkWeekly(1, 'won')];
    expect(computeElo(weekly, NOW)).toBe(1025);
  });

  it('la semaine courante ne compte pas (même active)', () => {
    expect(computeElo([mkWeekly(0, 'active')], NOW)).toBe(ELO_START);
    // Et une semaine passée encore `active` (pas résolue) est neutre.
    expect(computeElo([mkWeekly(1, 'active')], NOW)).toBe(ELO_START);
  });

  it('plancher au rating battu : gagner un 1150 met au moins à 1150', () => {
    // w-soir-2 est coté 1150 : la victoire prouve ce niveau, pas 1000+50.
    expect(computeElo([mkWeekly(1, 'won', 'ambitious', 'w-soir-2')], NOW)).toBe(
      1150,
    );
    // Le plancher ne REBAISSE jamais : à 1150 acquis, battre un 1000 = +25.
    const weekly = [
      mkWeekly(2, 'won', 'ambitious', 'w-soir-2'), // → 1150
      mkWeekly(1, 'won', 'accessible', 'w-saisie-3'), // 1150 + 25 (pas 1000)
    ];
    expect(computeElo(weekly, NOW)).toBe(1175);
    // Défi disparu du catalogue : plancher neutre, gain simple.
    expect(
      computeElo([mkWeekly(1, 'won', 'ambitious', 'w-disparu')], NOW),
    ).toBe(1050);
  });

  it('l’échec garde sa descente rapide malgré le plancher', () => {
    // 1150 prouvé puis un échec : −50, le plancher ne retient pas la chute.
    const weekly = [
      mkWeekly(2, 'won', 'ambitious', 'w-soir-2'),
      mkWeekly(1, 'lost'),
    ];
    expect(computeElo(weekly, NOW)).toBe(1100);
  });

  it('clamp au plafond', () => {
    // 40 victoires ambitieuses consécutives : 1000 + 40×50 = 3000 → 1900.
    const weekly = Array.from({ length: 40 }, (_, i) =>
      mkWeekly(40 - i, 'won', 'ambitious'),
    );
    expect(computeElo(weekly, NOW)).toBe(ELO_MAX);
  });
});
