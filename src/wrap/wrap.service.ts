import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ymd } from '../insights/insights.scoring';
import { BADGES } from '../insights/insights.constants';
import { computeWrap } from './wrap.compute';
import {
  WRAP_BADGE,
  WRAP_RELEASE,
  WRAP_VISIBLE_UNTIL,
  WRAP_WINDOW_END,
  WRAP_YEAR,
} from './wrap.constants';
import { WrapDto, WrapPayload, WrapSeenDto } from './dto/wrap.dto';

@Injectable()
export class WrapService {
  constructor(private prisma: PrismaService) {}

  /**
   * Prévisualisation locale (`WRAP_PREVIEW=1`, jamais sur Vercel) : ignore la
   * période de sortie et N'ÉCRIT RIEN (ni instantané, ni badge) — la base
   * locale étant celle de prod, un aperçu ne doit pas figer le vrai récap.
   */
  private isPreview(): boolean {
    return process.env.WRAP_PREVIEW === '1' && !process.env.VERCEL;
  }

  private isOpen(now: Date): boolean {
    return (
      now.getTime() >= WRAP_RELEASE.getTime() &&
      now.getTime() < WRAP_VISIBLE_UNTIL.getTime()
    );
  }

  async getWrap(userId: number, now: Date = new Date()): Promise<WrapDto> {
    const preview = this.isPreview();
    const base = { year: WRAP_YEAR, seen: false, wrap: null };
    if (!preview && !this.isOpen(now)) {
      return { ...base, status: 'unavailable' };
    }

    if (!preview) {
      const existing = await this.findSnapshot(userId);
      if (existing) return this.toReady(existing);
    }

    const payload = await this.compute(userId);
    if (!payload) return { ...base, status: 'ineligible' };
    if (preview) return { ...base, status: 'ready', wrap: payload };

    try {
      const created = await this.prisma.wrapSnapshot.create({
        data: {
          user_id: userId,
          year: WRAP_YEAR,
          payload: payload as unknown as Prisma.InputJsonValue,
        },
      });
      return this.toReady(created);
    } catch (e) {
      // P2002 = lecture concurrente : l'instantané du gagnant fait foi.
      if ((e as { code?: string })?.code !== 'P2002') throw e;
      const winner = await this.findSnapshot(userId);
      if (!winner) throw e;
      return this.toReady(winner);
    }
  }

  /** Stories regardées jusqu'au bout → badge souvenir. Idempotent. */
  async markSeen(userId: number, now: Date = new Date()): Promise<WrapSeenDto> {
    const out: WrapSeenDto = { ok: true, badgeId: WRAP_BADGE.id };
    if (this.isPreview()) return out;

    const snapshot = await this.findSnapshot(userId);
    if (!snapshot) throw new NotFoundException('Pas de Wrap à valider');
    if (!snapshot.seen_at) {
      await this.prisma.wrapSnapshot.update({
        where: { id: snapshot.id },
        data: { seen_at: now },
      });
    }
    try {
      await this.prisma.userBadge.create({
        data: { user_id: userId, badge_id: WRAP_BADGE.id, unlocked_at: now },
      });
    } catch (e) {
      if ((e as { code?: string })?.code !== 'P2002') throw e;
    }
    return out;
  }

  private findSnapshot(userId: number) {
    return this.prisma.wrapSnapshot.findUnique({
      where: { user_id_year: { user_id: userId, year: WRAP_YEAR } },
    });
  }

  private toReady(row: { payload: unknown; seen_at: Date | null }): WrapDto {
    return {
      year: WRAP_YEAR,
      status: 'ready',
      seen: row.seen_at != null,
      wrap: row.payload as WrapPayload,
    };
  }

  private async compute(userId: number): Promise<WrapPayload | null> {
    const before = { lt: WRAP_WINDOW_END };
    const [user, days, freezes, challengesWon, coins, badges] =
      await Promise.all([
        this.prisma.user.findUnique({ where: { id: userId } }),
        this.prisma.days.findMany({ where: { user_id: userId } }),
        this.prisma.freezeConsumption.findMany({ where: { user_id: userId } }),
        this.prisma.weeklyChallenge.count({
          where: { user_id: userId, status: 'won', week_start: before },
        }),
        this.prisma.coinTransaction.aggregate({
          where: { user_id: userId, amount: { gt: 0 } },
          _sum: { amount: true },
        }),
        this.prisma.userBadge.findMany({ where: { user_id: userId } }),
      ]);

    const achievementIds = new Set(BADGES.map((b) => b.id));
    return computeWrap({
      days,
      bridges: new Set(freezes.map((f) => ymd(f.day))),
      firstName: user?.name?.trim().split(/\s+/)[0] ?? null,
      challengesWon,
      coinsEarned: coins._sum.amount ?? 0,
      monthlyBadges: badges.filter((b) =>
        b.badge_id.startsWith(`season-${WRAP_YEAR}-`),
      ).length,
      achievements: badges.filter((b) => achievementIds.has(b.badge_id)).length,
    });
  }
}
