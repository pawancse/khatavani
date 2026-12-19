import type { Config } from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';
import type { PluginOptions as OpenApiPluginOptions } from 'docusaurus-plugin-openapi-docs';

const config: Config = {
  title: 'Khatavani',
  tagline: 'Zero-hardware, GST-ready POS for Indian shopkeepers',
  favicon: 'img/favicon.ico',

  url: 'https://docs.khatavani.in',
  baseUrl: '/',

  organizationName: 'khatavani-app',
  projectName: 'khatavani',

  onBrokenLinks: 'warn',
  onBrokenMarkdownLinks: 'warn',

  i18n: {
    defaultLocale: 'en',
    locales: ['en'],
  },

  plugins: [
    [
      'docusaurus-plugin-openapi-docs',
      {
        id: 'khatavani-api',
        docsPluginId: 'classic',
        config: {
          api: {
            specPath: '../../services/api/swagger.json',
            outputDir: 'docs/api',
            sidebarOptions: {
              groupPathsBy: 'tag',
              categoryLinkSource: 'tag',
            },
          } satisfies OpenApiPluginOptions['config'][string],
        },
      } satisfies [string, OpenApiPluginOptions][1],
    ],
  ],

  themes: ['docusaurus-theme-openapi-docs'],

  presets: [
    [
      'classic',
      {
        docs: {
          sidebarPath: './sidebars.ts',
          editUrl: 'https://github.com/khatavani-app/khatavani/edit/develop/apps/docs/',
          // ADRs live in docs/adr/ at the repo root — symlinked or copied at build time
          path: 'docs',
          routeBasePath: 'docs',
        },
        blog: false,
        theme: {
          customCss: './src/css/custom.css',
        },
      } satisfies Preset.Options,
    ],
  ],

  themeConfig: {
    image: 'img/khatavani-social-card.png',
    colorMode: {
      defaultMode: 'light',
      disableSwitch: false,
    },
    navbar: {
      title: 'Khatavani',
      logo: {
        alt: 'Khatavani Logo',
        src: 'img/logo.svg',
      },
      items: [
        {
          type: 'docSidebar',
          sidebarId: 'docs',
          position: 'left',
          label: 'Docs',
        },
        {
          to: '/docs/api',
          label: 'API Reference',
          position: 'left',
        },
        {
          href: 'https://github.com/khatavani-app/khatavani',
          label: 'GitHub',
          position: 'right',
        },
      ],
    },
    footer: {
      style: 'dark',
      links: [
        {
          title: 'Docs',
          items: [
            { label: 'Getting Started', to: '/docs/intro' },
            { label: 'ADRs', to: '/docs/adr' },
            { label: 'API Reference', to: '/docs/api' },
          ],
        },
        {
          title: 'Project',
          items: [
            {
              label: 'GitHub',
              href: 'https://github.com/khatavani-app/khatavani',
            },
            {
              label: 'Implementation Plan',
              href: 'https://github.com/khatavani-app/khatavani/blob/develop/ProjectPlans/implementation-plan.md',
            },
          ],
        },
      ],
      copyright: `© ${new Date().getFullYear()} Khatavani. Built with Docusaurus.`,
    },
    prism: {
      theme: { plain: { color: '#393A34', backgroundColor: '#f6f8fa' }, styles: [] },
      darkTheme: { plain: { color: '#F8F8F2', backgroundColor: '#282A36' }, styles: [] },
      additionalLanguages: ['bash', 'json', 'typescript', 'docker', 'yaml'],
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
