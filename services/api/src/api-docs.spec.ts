import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { setupApiDocs } from './api-docs';

describe('API documentation', () => {
  let app: INestApplication;

  const document = {
    openapi: '3.0.0',
    info: { title: 'Test API', version: '1.0' },
    paths: {},
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({}).compile();
    app = moduleRef.createNestApplication();
    setupApiDocs(app, document);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves the self-hosted interactive RapiDoc page', async () => {
    await request(app.getHttpServer() as Server)
      .get('/api/docs')
      .expect('Content-Type', /text\/html/)
      .expect(200)
      .expect(/spec-url="\/api\/docs-json"/)
      .expect(/allow-try="true"/)
      .expect(/allow-spec-url-load="false"/)
      .expect(/allow-spec-file-load="false"/);
  });

  it('serves the RapiDoc bundle locally', async () => {
    await request(app.getHttpServer() as Server)
      .get('/api/docs/rapidoc-min.js')
      .expect('Content-Type', /text\/javascript/)
      .expect(200)
      .expect((response) => {
        expect(response.text).toContain('rapi-doc');
      });
  });

  it('preserves the OpenAPI JSON and YAML endpoints', async () => {
    await request(app.getHttpServer() as Server)
      .get('/api/docs-json')
      .expect('Content-Type', /application\/json/)
      .expect(200)
      .expect(document);

    await request(app.getHttpServer() as Server)
      .get('/api/docs-yaml')
      .expect('Content-Type', /text\/yaml/)
      .expect(200)
      .expect(/title: Test API/);
  });
});
