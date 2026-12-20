import * as cdk from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import { Construct } from 'constructs';

/**
 * Persistent shared routing for the sandbox hostname. It does not create or
 * manage the sandbox application, certificate, or DNS records.
 */
export class SandboxEdgeStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: cdk.StackProps) {
    super(scope, id, props);

    const certificateArn = new cdk.CfnParameter(this, 'CertificateArn', {
      type: 'String',
      description: 'ACM certificate for the sandbox hostname in us-east-1',
      allowedPattern:
        '^arn:aws:acm:us-east-1:[0-9]{12}:certificate/[a-fA-F0-9-]{36}$',
      noEcho: true,
    });

    const pagesRequestPolicy = new cloudfront.OriginRequestPolicy(
      this,
      'PagesRequestPolicy',
      {
        headerBehavior: cloudfront.OriginRequestHeaderBehavior.allowList('Host'),
        cookieBehavior: cloudfront.OriginRequestCookieBehavior.none(),
        queryStringBehavior: cloudfront.OriginRequestQueryStringBehavior.none(),
      },
    );
    pagesRequestPolicy.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);

    const pagesOrigin = new origins.HttpOrigin('pawancse.github.io', {
      originId: 'github-pages',
      protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY,
      originSslProtocols: [cloudfront.OriginSslPolicy.TLS_V1_2],
    });
    const appOrigin = new origins.HttpOrigin('origin.sandbox.khatavani.in', {
      originId: 'sandbox-application',
      protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY,
      originSslProtocols: [cloudfront.OriginSslPolicy.TLS_V1_2],
    });
    const appBehavior: cloudfront.BehaviorOptions = {
      origin: appOrigin,
      viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
      cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
      originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER,
      compress: true,
    };

    const distribution = new cloudfront.Distribution(this, 'Distribution', {
      domainNames: ['sandbox.khatavani.in'],
      certificate: acm.Certificate.fromCertificateArn(
        this,
        'Certificate',
        certificateArn.valueAsString,
      ),
      minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
      defaultBehavior: {
        origin: pagesOrigin,
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        originRequestPolicy: pagesRequestPolicy,
        compress: true,
      },
      additionalBehaviors: {
        '/api': appBehavior,
        '/api/*': appBehavior,
        '/auth': appBehavior,
        '/auth/*': appBehavior,
        '/sync': appBehavior,
        '/sync/*': appBehavior,
      },
    });
    distribution.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
  }
}
