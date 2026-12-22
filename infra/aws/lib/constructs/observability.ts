import * as cdk from 'aws-cdk-lib';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cloudwatchActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as rds from 'aws-cdk-lib/aws-rds';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import { Construct } from 'constructs';

export interface ObservabilityProps {
  /** Stage name: "dev" or "prod" */
  readonly stageName: string;
  /** EC2 instance to monitor */
  readonly ec2Instance: ec2.Instance;
  /** RDS instance to monitor */
  readonly rdsInstance: rds.DatabaseInstance;
  /**
   * Shared API log group created in the parent stack.
   * Passed in so the Compute IAM policy can reference it before this
   * construct is instantiated, avoiding a circular dependency.
   */
  readonly apiLogGroup: logs.LogGroup;
}

/**
 * Provisions:
 *  - Additional CloudWatch log groups (Keycloak, PowerSync) alongside the
 *    shared apiLogGroup passed in from the parent stack
 *  - SNS topic for alarm notifications, with its ARN recorded in SSM
 *  - CloudWatch alarm: EC2 CPU > 80% for 5 consecutive minutes
 *  - CloudWatch alarm: RDS CPU > 80% for 5 consecutive minutes
 *  - CloudWatch alarm: RDS free storage < 2 GB
 */
export class Observability extends Construct {
  /** SNS topic receiving CloudWatch alarm notifications */
  public readonly alarmTopic: sns.Topic;

  constructor(scope: Construct, id: string, props: ObservabilityProps) {
    super(scope, id);

    // ── Additional Log Groups ─────────────────────────────────────────────────
    new logs.LogGroup(this, 'KeycloakLogGroup', {
      logGroupName: `/khatavani/${props.stageName}/keycloak`,
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    new logs.LogGroup(this, 'PowerSyncLogGroup', {
      logGroupName: `/khatavani/${props.stageName}/powersync`,
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // ── SNS Topic ─────────────────────────────────────────────────────────────
    this.alarmTopic = new sns.Topic(this, 'AlarmTopic', {
      topicName: `khatavani-alerts-${props.stageName}`,
      displayName: `Khatavani Alerts (${props.stageName})`,
    });
    new ssm.StringParameter(this, 'AlarmTopicArnParameter', {
      parameterName: `/khatavani/${props.stageName}/sns/alerts-topic-arn`,
      stringValue: this.alarmTopic.topicArn,
      description: 'SNS topic ARN for Khatavani CloudWatch alarm notifications',
    });

    const alarmAction = new cloudwatchActions.SnsAction(this.alarmTopic);

    // ── EC2 CPU Alarm ─────────────────────────────────────────────────────────
    const ec2CpuAlarm = new cloudwatch.Alarm(this, 'Ec2CpuAlarm', {
      alarmName: `khatavani-ec2-cpu-${props.stageName}`,
      alarmDescription:
        'EC2 CPU utilisation exceeded 80% for 5 consecutive minutes',
      metric: new cloudwatch.Metric({
        namespace: 'AWS/EC2',
        metricName: 'CPUUtilization',
        dimensionsMap: { InstanceId: props.ec2Instance.instanceId },
        period: cdk.Duration.minutes(1),
        statistic: 'Average',
      }),
      threshold: 80,
      evaluationPeriods: 5,
      comparisonOperator:
        cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    ec2CpuAlarm.addAlarmAction(alarmAction);
    ec2CpuAlarm.addOkAction(alarmAction);

    // ── RDS CPU Alarm ─────────────────────────────────────────────────────────
    const rdsCpuAlarm = new cloudwatch.Alarm(this, 'RdsCpuAlarm', {
      alarmName: `khatavani-rds-cpu-${props.stageName}`,
      alarmDescription:
        'RDS CPU utilisation exceeded 80% for 5 consecutive minutes',
      metric: new cloudwatch.Metric({
        namespace: 'AWS/RDS',
        metricName: 'CPUUtilization',
        dimensionsMap: {
          DBInstanceIdentifier: props.rdsInstance.instanceIdentifier,
        },
        period: cdk.Duration.minutes(1),
        statistic: 'Average',
      }),
      threshold: 80,
      evaluationPeriods: 5,
      comparisonOperator:
        cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    rdsCpuAlarm.addAlarmAction(alarmAction);
    rdsCpuAlarm.addOkAction(alarmAction);

    // ── RDS Free Storage Alarm ────────────────────────────────────────────────
    // Alert when free storage drops below 2 GB (10% of the 20 GB allocation).
    // 2 GB expressed in bytes: 2 * 1024 * 1024 * 1024 = 2147483648
    const twoGiBInBytes = 2 * 1024 * 1024 * 1024;
    const rdsFreeStorageAlarm = new cloudwatch.Alarm(
      this,
      'RdsFreeStorageAlarm',
      {
        alarmName: `khatavani-rds-storage-${props.stageName}`,
        alarmDescription: 'RDS free storage dropped below 2 GB',
        metric: new cloudwatch.Metric({
          namespace: 'AWS/RDS',
          metricName: 'FreeStorageSpace',
          dimensionsMap: {
            DBInstanceIdentifier: props.rdsInstance.instanceIdentifier,
          },
          period: cdk.Duration.minutes(5),
          statistic: 'Minimum',
        }),
        threshold: twoGiBInBytes,
        evaluationPeriods: 1,
        comparisonOperator:
          cloudwatch.ComparisonOperator.LESS_THAN_THRESHOLD,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      },
    );
    rdsFreeStorageAlarm.addAlarmAction(alarmAction);

    // ── Outputs ───────────────────────────────────────────────────────────────
    new cdk.CfnOutput(this, 'ApiLogGroupName', {
      exportName: `KhatavaniApiLogGroupName-${props.stageName}`,
      value: props.apiLogGroup.logGroupName,
      description: 'CloudWatch log group name for the NestJS API',
    });

    new cdk.CfnOutput(this, 'AlarmTopicArn', {
      exportName: `KhatavaniAlarmTopicArn-${props.stageName}`,
      value: this.alarmTopic.topicArn,
      description:
        'SNS topic ARN - after first deploy, store this in SSM Parameter Store ' +
        `at /khatavani/${props.stageName}/sns/alerts-topic-arn`,
    });
  }
}
