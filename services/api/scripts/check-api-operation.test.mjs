import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findMissingApiOperations } from './check-api-operation.mjs';

test('accepts HTTP controller methods with an ApiOperation decorator', () => {
  const source = `
    @Controller('shops')
    class ShopsController {
      @Get()
      @ApiOperation({ summary: 'List shops' })
      list() {}
    }
  `;

  assert.deepEqual(findMissingApiOperations(source, 'shops.controller.ts'), []);
});

test('reports HTTP controller methods missing ApiOperation', () => {
  const source = `
    @Controller('shops')
    class ShopsController {
      @Get()
      list() {}
    }
  `;

  assert.deepEqual(findMissingApiOperations(source, 'shops.controller.ts'), [
    { method: 'list', line: 4 },
  ]);
});

test('ignores helper methods and methods outside controllers', () => {
  const source = `
    class Helper {
      @Get()
      list() {}
    }
    @Controller('shops')
    class ShopsController {
      format() {}
    }
  `;

  assert.deepEqual(findMissingApiOperations(source, 'shops.controller.ts'), []);
});
