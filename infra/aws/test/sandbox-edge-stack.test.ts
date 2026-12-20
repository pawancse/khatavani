import * as cdk from 'aws-cdk-lib';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import { Match, Template } from 'aws-cdk-lib/assertions';

import { SandboxEdgeStack } from '../lib/sandbox-edge-stack';

function buildTemplate(): Template {
  const app = new cdk.App();
  return Template.fromStack(
    new SandboxEdgeStack(app, 'SandboxEdgeTest', {
      env: { account: '123456789012', region: 'us-east-2' },
    }),
  );
}

describe('SandboxEdgeStack', () => {
  const template = buildTemplate();
  const appPaths = ['/api', '/api/*', '/auth', '/auth/*', '/sync', '/sync/*'];

  it('retains the shared distribution and routes both origins over HTTPS', () => {
    template.resourceCountIs('AWS::CloudFront::Distribution', 1);
    template.hasResource('AWS::CloudFront::Distribution', {
      DeletionPolicy: 'Retain',
      UpdateReplacePolicy: 'Retain',
      Properties: {
        DistributionConfig: Match.objectLike({
          Aliases: ['sandbox.khatavani.in'],
          Enabled: true,
          Origins: Match.arrayWith([
            Match.objectLike({
              Id: 'github-pages',
              DomainName: 'pawancse.github.io',
              CustomOriginConfig: Match.objectLike({
                OriginProtocolPolicy: 'https-only',
                OriginSSLProtocols: ['TLSv1.2'],
              }),
            }),
            Match.objectLike({
              Id: 'sandbox-application',
              DomainName: 'origin.sandbox.khatavani.in',
              CustomOriginConfig: Match.objectLike({
                OriginProtocolPolicy: 'https-only',
                OriginSSLProtocols: ['TLSv1.2'],
              }),
            }),
          ]),
          DefaultCacheBehavior: Match.objectLike({
            TargetOriginId: 'github-pages',
            ViewerProtocolPolicy: 'redirect-to-https',
            AllowedMethods: ['GET', 'HEAD'],
            OriginRequestPolicyId: { Ref: Match.anyValue() },
          }),
          ViewerCertificate: Match.objectLike({
            AcmCertificateArn: { Ref: 'CertificateArn' },
            MinimumProtocolVersion: 'TLSv1.2_2021',
          }),
        }),
      },
    });
  });

  it('does not forward viewer credentials or query strings to GitHub Pages', () => {
    template.resourceCountIs('AWS::CloudFront::OriginRequestPolicy', 1);
    template.hasResource('AWS::CloudFront::OriginRequestPolicy', {
      DeletionPolicy: 'Retain',
      UpdateReplacePolicy: 'Retain',
      Properties: {
        OriginRequestPolicyConfig: Match.objectLike({
          HeadersConfig: {
            HeaderBehavior: 'whitelist',
            Headers: ['Host'],
          },
          CookiesConfig: { CookieBehavior: 'none' },
          QueryStringsConfig: { QueryStringBehavior: 'none' },
        }),
      },
    });
  });

  it('routes only application paths without caching authenticated responses', () => {
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: {
        CacheBehaviors: Match.arrayEquals(
          appPaths.map((path) =>
            Match.objectLike({
              PathPattern: path,
              TargetOriginId: 'sandbox-application',
              ViewerProtocolPolicy: 'redirect-to-https',
              CachePolicyId: cloudfront.CachePolicy.CACHING_DISABLED.cachePolicyId,
              OriginRequestPolicyId:
                cloudfront.OriginRequestPolicy.ALL_VIEWER.originRequestPolicyId,
              AllowedMethods: ['GET', 'HEAD', 'OPTIONS', 'PUT', 'PATCH', 'POST', 'DELETE'],
            }),
          ),
        ),
      },
    });
  });

  it('requires an explicitly supplied us-east-1 ACM certificate', () => {
    template.hasParameter('CertificateArn', {
      Type: 'String',
      NoEcho: true,
      AllowedPattern:
        '^arn:aws:acm:us-east-1:[0-9]{12}:certificate/[a-fA-F0-9-]{36}$',
    });
    template.resourceCountIs('AWS::Route53::RecordSet', 0);
    template.resourceCountIs('AWS::CertificateManager::Certificate', 0);
  });
});
