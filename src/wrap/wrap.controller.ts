import { Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { WrapService } from './wrap.service';
import { WrapDto, WrapSeenDto } from './dto/wrap.dto';

interface AuthedRequest extends Request {
  user: { id: number };
}

@ApiTags('wrap')
@Controller('me')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
export class WrapController {
  constructor(private readonly wrap: WrapService) {}

  @Get('wrap')
  @ApiOperation({
    summary:
      'Wrap annuel : stories du récap de l’année (figées à la première lecture). Disponible du 15 décembre au 31 janvier, à partir de 30 jours notés.',
  })
  @ApiResponse({ status: 200, type: WrapDto })
  getWrap(@Req() req: AuthedRequest): Promise<WrapDto> {
    return this.wrap.getWrap(req.user.id);
  }

  @Post('wrap/seen')
  @ApiOperation({
    summary:
      'Marque le Wrap comme regardé jusqu’au bout et attribue le badge souvenir (idempotent).',
  })
  @ApiResponse({ status: 201, type: WrapSeenDto })
  @ApiResponse({ status: 404, description: 'Aucun Wrap disponible à valider' })
  markSeen(@Req() req: AuthedRequest): Promise<WrapSeenDto> {
    return this.wrap.markSeen(req.user.id);
  }
}
