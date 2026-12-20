import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as rds from 'aws-cdk-lib/aws-rds';
import { Construct } from 'constructs';

import { Database } from './constructs/database';

export interface DevExistingComputeStackProps extends cdk.StackProps {
  readonly vpcId: string;
}

/**
 * Dev database and access resources for an existing EC2 instance.
 * The security group and instance profile are attached separately.
 */
export class DevExistingComputeStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: DevExistingComputeStackProps) {
    super(scope, id, props);

    const vpc = ec2.Vpc.fromLookup(this, 'Vpc', { vpcId: props.vpcId });
    const appSecurityGroup = new ec2.SecurityGroup(this, 'AppDatabaseAccess', {
      vpc,
      description: 'Attach to the dev app instance for database access',
      allowAllOutbound: false,
    });

    const database = new Database(this, 'Database', {
      stageName: 'dev',
      vpc,
      ec2SecurityGroup: appSecurityGroup,
    });
    appSecurityGroup.addEgressRule(
      database.securityGroup,
      ec2.Port.tcp(5432),
      'PostgreSQL to dev database',
    );
    const dbResource = database.instance.node.defaultChild;
    if (!(dbResource instanceof rds.CfnDBInstance)) {
      throw new Error('Expected the database construct to contain an RDS instance');
    }
    dbResource.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);

    const role = new iam.Role(this, 'InstanceRole', {
      assumedBy: new iam.ServicePrincipal('ec2.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('AmazonEC2ContainerRegistryReadOnly'),
      ],
    });
    role.addToPolicy(new iam.PolicyStatement({
      actions: [
        'ssm:DescribeAssociation',
        'ssm:GetDeployablePatchSnapshotForInstance',
        'ssm:GetDocument',
        'ssm:DescribeDocument',
        'ssm:GetManifest',
        'ssm:ListAssociations',
        'ssm:ListInstanceAssociations',
        'ssm:PutInventory',
        'ssm:PutComplianceItems',
        'ssm:PutConfigurePackageResult',
        'ssm:UpdateAssociationStatus',
        'ssm:UpdateInstanceAssociationStatus',
        'ssm:UpdateInstanceInformation',
        'ssmmessages:CreateControlChannel',
        'ssmmessages:CreateDataChannel',
        'ssmmessages:OpenControlChannel',
        'ssmmessages:OpenDataChannel',
        'ec2messages:AcknowledgeMessage',
        'ec2messages:DeleteMessage',
        'ec2messages:FailMessage',
        'ec2messages:GetEndpoint',
        'ec2messages:GetMessages',
        'ec2messages:SendReply',
      ],
      resources: ['*'],
    }));
    role.addToPolicy(new iam.PolicyStatement({
      actions: ['ssm:GetParametersByPath'],
      resources: [
        `arn:${this.partition}:ssm:${this.region}:${this.account}:parameter/khatavani/dev/runtime/*`,
      ],
    }));
    role.addToPolicy(new iam.PolicyStatement({
      actions: ['ssm:PutParameter'],
      resources: [
        `arn:${this.partition}:ssm:${this.region}:${this.account}:parameter/khatavani/dev/deploys/last-sha`,
      ],
    }));
    const profile = new iam.CfnInstanceProfile(this, 'InstanceProfile', {
      roles: [role.roleName],
    });

    new cdk.CfnOutput(this, 'AppDatabaseAccessSecurityGroupId', {
      value: appSecurityGroup.securityGroupId,
    });
    new cdk.CfnOutput(this, 'InstanceProfileName', {
      value: profile.ref,
    });
  }
}
