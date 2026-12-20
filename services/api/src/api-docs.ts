import { readFileSync } from 'node:fs';
import { dump } from 'js-yaml';
import type { INestApplication } from '@nestjs/common';
import type { OpenAPIObject } from '@nestjs/swagger';
import type { Request, Response } from 'express';

const rapidocBundle = readFileSync(require.resolve('rapidoc'), 'utf8');

const apiDocsHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <title>Khatavani API Reference</title>
    <script type="module" src="/api/docs/rapidoc-min.js"></script>
  </head>
  <body>
    <rapi-doc
      spec-url="/api/docs-json"
      render-style="read"
      allow-try="true"
      allow-spec-url-load="false"
      allow-spec-file-load="false"
    ></rapi-doc>
  </body>
</html>`;

export function setupApiDocs(
  app: INestApplication,
  document: OpenAPIObject,
): void {
  const adapter = app.getHttpAdapter();
  const send =
    (contentType: string, body: string) =>
    (_request: Request, response: Response): void => {
      adapter.setHeader(response, 'Content-Type', contentType);
      adapter.reply(response, body);
    };

  adapter.get('/api/docs', send('text/html; charset=utf-8', apiDocsHtml));
  adapter.get('/api/docs/', send('text/html; charset=utf-8', apiDocsHtml));
  adapter.get(
    '/api/docs/rapidoc-min.js',
    send('text/javascript; charset=utf-8', rapidocBundle),
  );
  adapter.get(
    '/api/docs-json',
    send('application/json; charset=utf-8', JSON.stringify(document)),
  );
  adapter.get(
    '/api/docs-yaml',
    send(
      'text/yaml; charset=utf-8',
      dump(document, { skipInvalid: true, noRefs: true }),
    ),
  );
}
