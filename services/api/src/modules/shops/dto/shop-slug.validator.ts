import { registerDecorator, type ValidationOptions } from 'class-validator';

export function IsShopSlug(validationOptions?: ValidationOptions): PropertyDecorator {
  return (target: object, propertyKey: string | symbol): void => {
    registerDecorator({
      name: 'isShopSlug',
      target: target.constructor,
      propertyName: String(propertyKey),
      ...(validationOptions !== undefined ? { options: validationOptions } : {}),
      validator: {
        validate(value: unknown): boolean {
          if (typeof value !== 'string') {
            return false;
          }
          const segments = value.split('-');
          return segments.every(
            (segment) =>
              segment.length > 0 &&
              [...segment].every(
                (character) =>
                  (character >= 'a' && character <= 'z') || (character >= '0' && character <= '9'),
              ),
          );
        },
      },
    });
  };
}
