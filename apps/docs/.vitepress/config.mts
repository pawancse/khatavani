import { env } from 'node:process';
import { defineConfig } from 'vitepress';

export default defineConfig({
  title: 'Khatavani',
  description: 'Zero-hardware, GST-ready POS for Indian shopkeepers',
  base: env.GITHUB_ACTIONS === 'true' ? '/khatavani/' : '/',
  cleanUrls: true,
  outDir: 'build',
  themeConfig: {
    nav: [
      { text: 'Docs', link: '/docs/intro' },
      { text: 'API Reference', link: '/docs/api' },
      {
        text: 'GitHub',
        link: 'https://github.com/khatavani-app/khatavani',
      },
    ],
    sidebar: {
      '/docs/': [
        { text: 'Introduction', link: '/docs/intro' },
        {
          text: 'Architecture Decisions',
          items: [
            { text: 'Overview', link: '/docs/adr' },
            {
              text: 'ADR-001: Monorepo and Tech Stack',
              link: '/docs/adr/adr-001-monorepo-and-tech-stack',
            },
            {
              text: 'ADR-002: Offline-First Sync',
              link: '/docs/adr/adr-002-offline-first-sync-strategy',
            },
            {
              text: 'ADR-003: Financial Data Precision',
              link: '/docs/adr/adr-003-financial-data-precision',
            },
            {
              text: 'ADR-004: AWS Infrastructure Bootstrap',
              link: '/docs/adr/adr-004-aws-infrastructure-bootstrap',
            },
            {
              text: 'ADR-005: Docker Compose on EC2',
              link: '/docs/adr/adr-005-docker-compose-on-ec2',
            },
            {
              text: 'ADR-006: Keycloak RBAC',
              link: '/docs/adr/adr-006-keycloak-rbac',
            },
            {
              text: 'ADR-007: Documentation Site Framework',
              link: '/docs/adr/adr-007-documentation-site-framework',
            },
          ],
        },
        {
          text: 'Development',
          items: [
            {
              text: 'Getting Started',
              link: '/docs/development/getting-started',
            },
            {
              text: 'Coding Standards',
              link: '/docs/development/coding-standards',
            },
            {
              text: 'Deployment',
              link: '/docs/development/deployment',
            },
          ],
        },
        { text: 'API Reference', link: '/docs/api' },
      ],
    },
    search: { provider: 'local' },
    footer: {
      message: '© Khatavani',
      copyright: 'Built with VitePress',
    },
  },
});
