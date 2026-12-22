import * as cdk from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as s3 from 'aws-cdk-lib/aws-s3';
import { Construct } from 'constructs';

export interface StorageProps {
  /** Stage name: "dev" or "prod" */
  readonly stageName: string;
  /** AWS account ID — used to create a globally-unique S3 bucket name */
  readonly account: string;
}

/**
 * Provisions:
 *  - DynamoDB table: PAY_PER_REQUEST, partition key shopId, sort key eventId, TTL on expiresAt
 *  - S3 bucket: versioning on, block all public access, lifecycle to IA after 30 days
 */
export class Storage extends Construct {
  /** Append-only ledger events table */
  public readonly ledgerTable: dynamodb.Table;
  /** PDF receipts, backups, and static assets */
  public readonly assetsBucket: s3.Bucket;

  constructor(scope: Construct, id: string, props: StorageProps) {
    super(scope, id);

    const isProduction = props.stageName === 'prod';

    // ── DynamoDB — Ledger Events ──────────────────────────────────────────────
    //
    // Design rules (from ADR-003 and business rules):
    //   - Append-only: no UPDATE or DELETE operations ever
    //   - PAY_PER_REQUEST: dev traffic is negligible; avoids provisioned-capacity cost
    //   - TTL on expiresAt: allows future archival of old events if needed
    //   - GST mandates 6-year archival — TTL is opt-in per record, not forced
    this.ledgerTable = new dynamodb.Table(this, 'LedgerTable', {
      tableName: `khatavani-ledger-${props.stageName}`,
      partitionKey: {
        name: 'shopId',
        type: dynamodb.AttributeType.STRING,
      },
      sortKey: {
        name: 'eventId',
        type: dynamodb.AttributeType.STRING,
      },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      ...(props.stageName === 'sandbox' ? {} : { timeToLiveAttribute: 'expiresAt' }),

      // Point-in-time recovery is NOT enabled on either stage.
      // PITR costs $0.20/GB/month — it is not covered by the DynamoDB free tier.
      // No replacement backup is currently configured. This reduces cost but
      // means a table restore will not be available if data is lost.
      pointInTimeRecoverySpecification: {
        pointInTimeRecoveryEnabled: false,
      },

      // Encryption at rest using AWS-managed key (free)
      encryption: dynamodb.TableEncryption.AWS_MANAGED,

      removalPolicy: isProduction
        ? cdk.RemovalPolicy.RETAIN
        : cdk.RemovalPolicy.DESTROY,
    });

    // Global Secondary Index: query all events for a shop sorted by timestamp
    this.ledgerTable.addGlobalSecondaryIndex({
      indexName: 'shopId-createdAt-index',
      partitionKey: {
        name: 'shopId',
        type: dynamodb.AttributeType.STRING,
      },
      sortKey: {
        name: 'createdAt',
        type: dynamodb.AttributeType.STRING, // ISO-8601 string — sorts lexicographically
      },
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // ── S3 — Assets Bucket ────────────────────────────────────────────────────
    //
    // Bucket name: khatavani-assets-{account}-{stageName}
    // Account ID in the name makes it globally unique without a random suffix,
    // which keeps the name predictable for scripts and CI.
    this.assetsBucket = new s3.Bucket(this, 'AssetsBucket', {
      bucketName: `khatavani-assets-${props.account}-${props.stageName}`,

      // Versioning: required for backup/restore and audit trail
      versioned: true,

      // Block all public access — objects are served via signed URLs only
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      publicReadAccess: false,

      // Encryption at rest
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,

      // Lifecycle rules
      lifecycleRules:
        props.stageName === 'sandbox'
          ? []
          : [
              {
                id: 'transition-to-ia',
                enabled: true,
                transitions: [
                  {
                    // Move objects to S3 Standard-IA after 30 days to reduce storage cost
                    storageClass: s3.StorageClass.INFREQUENT_ACCESS,
                    transitionAfter: cdk.Duration.days(30),
                  },
                  {
                    // Move to Glacier after 1 year (GST 6-year archival at low cost)
                    storageClass: s3.StorageClass.GLACIER,
                    transitionAfter: cdk.Duration.days(365),
                  },
                ],
              },
              {
                id: 'expire-old-versions',
                enabled: true,
                // Limit noncurrent-version retention; this does not cap total bucket
                // storage, and must remain consistent with document-retention needs.
                noncurrentVersionExpiration: cdk.Duration.days(30),
              },
            ],

      // For dev: destroy bucket and all objects on stack deletion
      // For prod: retain bucket (financial records must survive stack deletion)
      removalPolicy: isProduction
        ? cdk.RemovalPolicy.RETAIN
        : cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: !isProduction,
    });

    // ── Outputs ───────────────────────────────────────────────────────────────
    new cdk.CfnOutput(this, 'LedgerTableName', {
      exportName: `KhatavaniLedgerTableName-${props.stageName}`,
      value: this.ledgerTable.tableName,
      description: 'DynamoDB ledger events table name',
    });

    new cdk.CfnOutput(this, 'LedgerTableArn', {
      exportName: `KhatavaniLedgerTableArn-${props.stageName}`,
      value: this.ledgerTable.tableArn,
      description: 'DynamoDB ledger events table ARN',
    });

    new cdk.CfnOutput(this, 'AssetsBucketName', {
      exportName: `KhatavaniAssetsBucketName-${props.stageName}`,
      value: this.assetsBucket.bucketName,
      description: 'S3 assets bucket name',
    });

    new cdk.CfnOutput(this, 'AssetsBucketArn', {
      exportName: `KhatavaniAssetsBucketArn-${props.stageName}`,
      value: this.assetsBucket.bucketArn,
      description: 'S3 assets bucket ARN',
    });
  }
}
