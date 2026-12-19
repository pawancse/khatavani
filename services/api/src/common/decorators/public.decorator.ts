import { SetMetadata, type CustomDecorator } from '@nestjs/common';

export const PUBLIC_ROUTE_METADATA = 'khatavani:public-route';

export const Public = (): CustomDecorator<string> => SetMetadata(PUBLIC_ROUTE_METADATA, true);
