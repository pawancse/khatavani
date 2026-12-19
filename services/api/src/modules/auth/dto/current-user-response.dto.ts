import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CurrentUserResponseDto {
  @ApiProperty({ format: 'uuid', description: 'Application user identifier' })
  id!: string;

  @ApiProperty({ description: 'Keycloak subject identifier' })
  sub!: string;

  @ApiPropertyOptional({ format: 'email' })
  email?: string;

  @ApiPropertyOptional({ description: 'Keycloak preferred username' })
  username?: string;

  @ApiProperty({ type: [String], description: 'Keycloak realm roles' })
  roles!: string[];

  @ApiPropertyOptional({ description: 'Active shop tenant identifier' })
  shopId?: string;
}
