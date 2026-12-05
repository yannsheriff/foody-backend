import { Days } from '@prisma/client';
import { WrapService } from './wrap.service';
import { WRAP_BADGE } from './wrap.constants';

const OPEN = new Date(Date.UTC(2026, 11, 20, 10)); // 20 décembre 2026
const BEFORE = new Date(Date.UTC(2026, 11, 14, 23)); // veille de la sortie
const AFTER = new Date(Date.UTC(2027, 1, 1, 0)); // 1ᵉʳ février 2027

function mkDays(n: number): Days[] {
  return Array.from(
    { length: n },
    (_, i) =>
      ({
        id: i + 1,
        user_id: 1,
        date: new Date(Date.UTC(2026, 5, 1 + i, 12)),
        morning_score: 'leger',
        afternoon_score: 'normal',
        evening_score: 'leger',
        snack: 0,
        sport: false,
        sport_level: 'none',
        sport_type: null,
        meals_completed_at: null,
        cheat_slot: null,
      }) as Days,
  );
}

function mkPrisma(days: Days[]) {
  const snapshots: any[] = [];
  const badges: any[] = [];
  return {
    snapshots,
    badges,
    user: { findUnique: jest.fn(async () => ({ id: 1, name: 'Yann C' })) },
    days: { findMany: jest.fn(async () => days) },
    freezeConsumption: { findMany: jest.fn(async () => []) },
    weeklyChallenge: { count: jest.fn(async () => 2) },
    coinTransaction: {
      aggregate: jest.fn(async () => ({ _sum: { amount: 80 } })),
    },
    userBadge: {
      findMany: jest.fn(async () => badges),
      create: jest.fn(async ({ data }: any) => {
        if (badges.some((b) => b.badge_id === data.badge_id)) {
          throw { code: 'P2002' };
        }
        badges.push(data);
        return data;
      }),
    },
    wrapSnapshot: {
      findUnique: jest.fn(async () => snapshots[0] ?? null),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: 1, seen_at: null, ...data };
        snapshots.push(row);
        return row;
      }),
      update: jest.fn(async ({ data }: any) => {
        Object.assign(snapshots[0], data);
        return snapshots[0];
      }),
    },
  };
}

describe('WrapService', () => {
  const env = process.env.WRAP_PREVIEW;
  afterEach(() => {
    process.env.WRAP_PREVIEW = env;
  });
  beforeEach(() => {
    delete process.env.WRAP_PREVIEW;
  });

  it('indisponible avant la sortie et après fin janvier, sans rien calculer', async () => {
    const prisma = mkPrisma(mkDays(60));
    const service = new WrapService(prisma as any);
    expect((await service.getWrap(1, BEFORE)).status).toBe('unavailable');
    expect((await service.getWrap(1, AFTER)).status).toBe('unavailable');
    expect(prisma.days.findMany).not.toHaveBeenCalled();
  });

  it('inéligible sous le seuil : aucun instantané créé', async () => {
    const prisma = mkPrisma(mkDays(10));
    const out = await new WrapService(prisma as any).getWrap(1, OPEN);
    expect(out.status).toBe('ineligible');
    expect(prisma.snapshots).toHaveLength(0);
  });

  it('fige les stories à la première lecture', async () => {
    const days = mkDays(40);
    const prisma = mkPrisma(days);
    const service = new WrapService(prisma as any);
    const first = await service.getWrap(1, OPEN);
    expect(first.status).toBe('ready');
    expect(first.wrap?.slides[0].title).toBe('Ton année, Yann.');

    // Des jours ajoutés après coup ne changent plus le récap.
    days.push(...mkDays(80).slice(40));
    const second = await service.getWrap(1, OPEN);
    expect(second.wrap).toEqual(first.wrap);
    expect(prisma.wrapSnapshot.create).toHaveBeenCalledTimes(1);
  });

  it('markSeen attribue le badge souvenir, une seule fois', async () => {
    const prisma = mkPrisma(mkDays(40));
    const service = new WrapService(prisma as any);
    await service.getWrap(1, OPEN);
    expect(await service.markSeen(1, OPEN)).toEqual({
      ok: true,
      badgeId: WRAP_BADGE.id,
    });
    await service.markSeen(1, OPEN); // idempotent
    expect(prisma.badges).toHaveLength(1);
    expect((await service.getWrap(1, OPEN)).seen).toBe(true);
  });

  it('markSeen sans Wrap → 404', async () => {
    const service = new WrapService(mkPrisma(mkDays(40)) as any);
    await expect(service.markSeen(1, OPEN)).rejects.toThrow('Pas de Wrap');
  });

  it('prévisualisation : disponible hors période, mais n’écrit rien', async () => {
    process.env.WRAP_PREVIEW = '1';
    const prisma = mkPrisma(mkDays(40));
    const service = new WrapService(prisma as any);
    expect((await service.getWrap(1, BEFORE)).status).toBe('ready');
    await service.markSeen(1, BEFORE);
    expect(prisma.snapshots).toHaveLength(0);
    expect(prisma.badges).toHaveLength(0);
  });
});
