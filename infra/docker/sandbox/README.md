# Sandbox runtime

This bundle is for the isolated, synthetic Ohio sandbox only. It is not a
deployment mechanism: the protected pipeline, configuration delivery,
certificate renewal, schema setup and live smoke checks are not yet implemented.
Do not use the dev/prod deployment script with this bundle.

The API image must be supplied by immutable digest after its build, scan and
runtime checks. Parameter Store must supply the database and administrator
credentials privately. The Keycloak JDBC URL must target an existing,
separate `keycloak` schema in the sandbox database. Creating that schema and
running Prisma migrations require a verified synthetic target and repeatable
deployment setup; neither is performed by Compose.

Nginx publishes only ports 80 and 443, exposes API and auth routes, and rejects
Grafana and Keycloak administration routes. Grafana has no public port and
uses an isolated network. Access to Grafana or Keycloak administration needs a
separately controlled operator path. The certificate directory must contain a
valid trusted certificate and key; the certificate must match the origin
domain or forwarded API hostname. ACME issuance and renewal need a bootstrap
mechanism before this HTTPS configuration can start. Do not substitute a
self-signed certificate for deployment.

The memory limits are initial safeguards, not measured capacity. Health,
resource usage, TLS, authentication, and the unchanged GitHub Pages route must
be verified after deployment. PowerSync is deferred and is not included.
