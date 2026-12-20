import { readFileSync, readdirSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROUTE_DECORATORS = new Set([
  'All',
  'Delete',
  'Get',
  'Head',
  'Options',
  'Patch',
  'Post',
  'Put',
  'Sse',
]);

function getDecorators(node) {
  return ts.canHaveDecorators(node) ? (ts.getDecorators(node) ?? []) : [];
}

function getDecoratorName(decorator) {
  let expression = decorator.expression;
  if (ts.isCallExpression(expression)) {
    expression = expression.expression;
  }
  if (ts.isIdentifier(expression)) {
    return expression.text;
  }
  return ts.isPropertyAccessExpression(expression) ? expression.name.text : undefined;
}

export function findMissingApiOperations(sourceText, filePath) {
  const sourceFile = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true);
  const missing = [];

  for (const statement of sourceFile.statements) {
    if (!ts.isClassDeclaration(statement)) {
      continue;
    }

    const classDecorators = getDecorators(statement).map(getDecoratorName);
    if (!classDecorators.includes('Controller')) {
      continue;
    }

    for (const member of statement.members) {
      if (!ts.isMethodDeclaration(member)) {
        continue;
      }

      const methodDecorators = getDecorators(member).map(getDecoratorName);
      if (
        !methodDecorators.some((name) => ROUTE_DECORATORS.has(name ?? '')) ||
        methodDecorators.includes('ApiOperation')
      ) {
        continue;
      }

      const line = sourceFile.getLineAndCharacterOfPosition(member.getStart()).line + 1;
      missing.push({ method: member.name.getText(sourceFile), line });
    }
  }

  return missing;
}

function findControllerFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      return findControllerFiles(path);
    }
    return entry.isFile() && entry.name.endsWith('.controller.ts') ? [path] : [];
  });
}

function runCheck() {
  const scriptDirectory = dirname(fileURLToPath(import.meta.url));
  const sourceDirectory = resolve(scriptDirectory, '../src');
  const files = findControllerFiles(sourceDirectory);
  const failures = files.flatMap((filePath) =>
    findMissingApiOperations(readFileSync(filePath, 'utf8'), filePath).map(
      ({ method, line }) =>
        `${relative(sourceDirectory, filePath)}:${line} ${method}() is missing @ApiOperation`,
    ),
  );

  if (failures.length > 0) {
    console.error(failures.join('\n'));
    process.exitCode = 1;
    return;
  }

  console.log(`Validated ${files.length} controller files; all HTTP routes declare @ApiOperation.`);
}

const entryPoint = process.argv[1];
if (entryPoint !== undefined && resolve(entryPoint) === fileURLToPath(import.meta.url)) {
  runCheck();
}
