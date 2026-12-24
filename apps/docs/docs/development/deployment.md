# Deployment

The Phase 0 target is the separately provisioned synthetic sandbox in
`us-east-2`. Application deployment has not yet been verified. Dev, staging,
and production environments require separate plans, cost reviews, and approval.

The legacy shared-host workflow is disabled: it does not push an image or
deploy to EC2. A manual run fails with an explanation. The CI sandbox image
job builds, scans, and tests the API image without publishing it.
After protected read-only discovery, a handoff job verifies the tested image
and runtime bundle from the same CI run. It does not deploy the application.

The intended sandbox pipeline will resolve the existing infrastructure
dynamically and deploy only after the protected environment gate and separate
scope-specific approval. It must run migrations, synthetic setup, and HTTPS
and application smoke tests. The API hostname target is
`api.sandbox.khatavani.in` through CloudFront; DNS, origin TLS, and the
preserved GitHub Pages route must be verified before an approved deployment.

Provisioning and teardown are separate owner-operated commands. Neither CI nor
deployment invokes them. The sandbox stays running until its owner chooses
to perform a separately approved teardown. The `--hours` estimate does not
shut it down.

See the [sandbox operations guide](https://github.com/pawancse/khatavani/blob/develop/infra/aws/README.md)
for lifecycle prerequisites and approval requirements. Do not publish
credentials, runtime parameters, billing records, or private approval files.
