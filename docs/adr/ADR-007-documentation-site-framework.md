# ADR-007: Documentation Site Framework

**Date:** 2026-12-20
**Status:** Accepted
**Deciders:** Project developer
**Tags:** documentation, dependencies, security

## Context

The documentation site is primarily Markdown and architecture decision records. The Docusaurus build dependency tree included `html-minifier-terser` versions flagged by the OWASP dependency scan. The site does not use a blog or require a React-based documentation framework.

## Decision

Replace Docusaurus with VitePress. Keep the site static and Markdown-first, use VitePress local search, and keep `docs/adr/` as the canonical source for ADRs.

## Consequences

- Docusaurus and its framework-specific dependencies are removed from the documentation workspace.
- The docs site build and local preview use VitePress.
- VitePress uses Vite 6.4.6, the patched release, through a package-scoped npm override.
- ADRs remain maintained in the repository root and are copied into the site with URL-safe lowercase names.
- The interactive API reference remains provided by the API service and linked from the documentation site.

## Alternatives Considered

- Keep Docusaurus and upgrade or override its HTML minifier: rejected because the flagged versions remain in its transitive build graph.
- Astro Starlight: capable, but more framework than needed for the current Markdown-only site.
