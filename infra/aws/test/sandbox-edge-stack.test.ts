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
  it('retains an API-only distribution with HTTPS to the sandbox origin', () => {
    template.resourceCountIs('AWS::CloudFront::Distribution', 1);
    template.hasResource('AWS::CloudFront::Distribution', {
      DeletionPolicy: 'Retain',
      UpdateReplacePolicy: 'Retain',
      Properties: {
        DistributionConfig: Match.objectLike({
          Aliases: ['api.sandbox.khatavani.in'],
          Enabled: true,
          Origins: Match.arrayEquals([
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
            TargetOriginId: 'sandbox-application',
            ViewerProtocolPolicy: 'redirect-to-https',
            AllowedMethods: ['GET', 'HEAD', 'OPTIONS', 'PUT', 'PATCH', 'POST', 'DELETE'],
            CachePolicyId: cloudfront.CachePolicy.CACHING_DISABLED.cachePolicyId,
            OriginRequestPolicyId:
              cloudfront.OriginRequestPolicy.ALL_VIEWER.originRequestPolicyId,
          }),
          ViewerCertificate: Match.objectLike({
            AcmCertificateArn: { Ref: 'CertificateArn' },
            MinimumProtocolVersion: 'TLSv1.2_2021',
          }),
        }),
      },
    });
  });

  it('does not create DNS or route GitHub Pages through the API distribution', () => {
    template.resourceCountIs('AWS::CloudFront::OriginRequestPolicy', 0);
    template.resourceCountIs('AWS::Route53::RecordSet', 0);
  });

  it('requires an explicitly supplied us-east-1 ACM certificate', () => {
    template.hasParameter('CertificateArn', {
      Type: 'String',
      NoEcho: true,
      AllowedPattern:
        '^arn:aws:acm:us-east-1:[0-9]{12}:certificate/[a-fA-F0-9-]{36}$',
    });
    template.resourceCountIs('AWS::CertificateManager::Certificate', 0);
  });
});
