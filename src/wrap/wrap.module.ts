import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { WrapController } from './wrap.controller';
import { WrapService } from './wrap.service';

@Module({
  imports: [PrismaModule],
  controllers: [WrapController],
  providers: [WrapService],
})
export class WrapModule {}
