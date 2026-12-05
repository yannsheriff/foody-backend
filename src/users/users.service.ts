import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import * as bcrypt from 'bcrypt';

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  private excludePassword(user: any) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { password, ...userWithoutPassword } = user;
    return userWithoutPassword;
  }

  async create(createUserDto: CreateUserDto) {
    const hashedPassword = await bcrypt.hash(createUserDto.password, 10);
    const user = await this.prisma.user.create({
      data: {
        ...createUserDto,
        password: hashedPassword,
      },
    });
    return this.excludePassword(user);
  }

  async findByAppleSub(sub: string) {
    return this.prisma.user.findUnique({ where: { apple_sub: sub } });
  }

  async linkAppleSub(id: number, sub: string) {
    return this.prisma.user.update({
      where: { id },
      data: { apple_sub: sub },
    });
  }

  async findOne(id: number) {
    const user = await this.prisma.user.findUnique({
      where: { id },
    });
    if (!user) throw new NotFoundException(`User with ID ${id} not found`);
    return this.excludePassword(user);
  }

  async update(id: number, updateUserDto: UpdateUserDto) {
    await this.findOne(id);
    // password est optionnel : ne le hasher (et ne l'écrire) que s'il est fourni.
    const data: UpdateUserDto = { ...updateUserDto };
    if (updateUserDto.password) {
      data.password = await bcrypt.hash(updateUserDto.password, 10);
    }
    const user = await this.prisma.user.update({
      where: { id },
      data,
    });
    return this.excludePassword(user);
  }

  async remove(id: number) {
    await this.findOne(id);
    // Suppression de compte (guideline App Store 5.1.1(v)) : purge complète et
    // transactionnelle — journal, défis, badges, pièces, gels, push — avant
    // l'utilisateur lui-même. Irréversible.
    await this.prisma.$transaction([
      this.prisma.pushSubscription.deleteMany({ where: { user_id: id } }),
      this.prisma.userChallenge.deleteMany({ where: { user_id: id } }),
      this.prisma.weeklyChallenge.deleteMany({ where: { user_id: id } }),
      this.prisma.userBadge.deleteMany({ where: { user_id: id } }),
      this.prisma.coinTransaction.deleteMany({ where: { user_id: id } }),
      this.prisma.freezeConsumption.deleteMany({ where: { user_id: id } }),
      this.prisma.wrapSnapshot.deleteMany({ where: { user_id: id } }),
      this.prisma.days.deleteMany({ where: { user_id: id } }),
      this.prisma.user.delete({ where: { id } }),
    ]);
    return { ok: true };
  }

  async findByEmail(email: string) {
    const user = await this.prisma.user.findUnique({
      where: { email },
    });
    if (!user)
      throw new NotFoundException(`User with email ${email} not found`);
    return user;
  }
}
