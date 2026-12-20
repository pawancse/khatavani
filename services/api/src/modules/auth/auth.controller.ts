import { Controller, Get } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { KeycloakTokenPayload } from '../../common/guards/keycloak-auth.guard';
import { CurrentUserResponseDto } from './dto/current-user-response.dto';
import { AuthService } from './auth.service';

@ApiTags('auth')
@ApiBearerAuth()
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Get('me')
  @ApiOperation({ summary: 'Get the authenticated user profile' })
  @ApiOkResponse({ type: CurrentUserResponseDto })
  @ApiUnauthorizedResponse({ description: 'A valid bearer token is required' })
  async getCurrentUser(@CurrentUser() user: KeycloakTokenPayload): Promise<CurrentUserResponseDto> {
    const persistedUser = await this.auth.syncUser(user);
    return {
      id: persistedUser.id,
      sub: user.sub,
      ...(user.email !== undefined ? { email: user.email } : {}),
      ...(user.preferred_username !== undefined ? { username: user.preferred_username } : {}),
      roles: user.realm_access?.roles ?? [],
      ...(user.shop_id !== undefined ? { shopId: user.shop_id } : {}),
    };
  }
}
