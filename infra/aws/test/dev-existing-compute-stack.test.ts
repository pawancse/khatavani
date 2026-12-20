import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';

import { DevExistingComputeStack } from '../lib/dev-existing-compute-stack';

function buildTemplate(): Template {
  const app = new cdk.App({
    context: {
      'vpc-provider:account=123456789012:filter.vpc-id=vpc-0123456789abcdef0:region=us-east-2:returnAsymmetricSubnets=true': {
        vpcId: 'vpc-0123456789abcdef0',
        vpcCidrBlock: '172.31.0.0/16',
        availabilityZones: [],
        subnetGroups: [{
          name: 'Public',
          type: 'Public',
          subnets: [
            {
              subnetId: 'subnet-0123456789abcdef0',
              cidr: '172.31.0.0/20',
              availabilityZone: 'us-east-2a',
              routeTableId: 'rtb-0123456789abcdef0',
            },
            {
              subnetId: 'subnet-0123456789abcdef1',
              cidr: '172.31.16.0/20',
              availabilityZone: 'us-east-2b',
              routeTableId: 'rtb-0123456789abcdef1',
            },
          ],
        }],
      },
    },
  });
  return Template.fromStack(new DevExistingComputeStack(app, 'Dev', {
    env: { account: '123456789012', region: 'us-east-2' },
    vpcId: 'vpc-0123456789abcdef0',
  }));
}

describe('DevExistingComputeStack', () => {
  const template = buildTemplate();

  it('creates a private retained database without creating an EC2 instance', () => {
    template.resourceCountIs('AWS::EC2::Instance', 0);
    template.resourceCountIs('AWS::RDS::DBInstance', 1);
    template.hasResource('AWS::RDS::DBInstance', {
      DeletionPolicy: 'Retain',
      UpdateReplacePolicy: 'Retain',
      Properties: Match.objectLike({
        DBInstanceClass: 'db.t3.micro',
        PubliclyAccessible: false,
        StorageEncrypted: true,
        MasterUserPassword: Match.stringLikeRegexp('resolve:ssm-secure'),
      }),
    });
  });

  it('limits database ingress to the dedicated app security group', () => {
    const groups = template.findResources('AWS::EC2::SecurityGroup');
    const appId = Object.keys(groups).find(
      (key) => groups[key].Properties?.GroupDescription ===
        'Attach to the dev app instance for database access',
    );
    expect(appId).toBeDefined();
    template.hasResourceProperties('AWS::EC2::SecurityGroup', {
      GroupDescription: 'RDS security group - allows PostgreSQL from EC2 SG only',
      SecurityGroupIngress: [{
        FromPort: 5432,
        ToPort: 5432,
        IpProtocol: 'tcp',
        SourceSecurityGroupId: { 'Fn::GetAtt': [appId, 'GroupId'] },
        Description: 'PostgreSQL from EC2 app server',
      }],
    });
    const databaseId = Object.keys(groups).find(
      (key) => groups[key].Properties?.GroupDescription ===
        'RDS security group - allows PostgreSQL from EC2 SG only',
    );
    expect(databaseId).toBeDefined();
    template.hasResourceProperties('AWS::EC2::SecurityGroupEgress', {
      GroupId: { 'Fn::GetAtt': [appId, 'GroupId'] },
      DestinationSecurityGroupId: { 'Fn::GetAtt': [databaseId, 'GroupId'] },
      FromPort: 5432,
      ToPort: 5432,
      IpProtocol: 'tcp',
    });
  });

  it('creates an instance profile with stage-scoped runtime permissions', () => {
    template.resourceCountIs('AWS::IAM::InstanceProfile', 1);
    const roles = template.findResources('AWS::IAM::Role');
    const instanceRole = Object.values(roles).find(
      (role) => role.Properties?.AssumeRolePolicyDocument?.Statement?.some(
        (statement: { Principal?: { Service?: string } }) =>
          statement.Principal?.Service === 'ec2.amazonaws.com',
      ),
    );
    expect(JSON.stringify(instanceRole)).not.toContain('AmazonSSMManagedInstanceCore');
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: 'ssm:GetParametersByPath',
            Resource: Match.objectLike({
              'Fn::Join': Match.arrayWith([
                Match.arrayWith([Match.stringLikeRegexp('parameter/khatavani/dev/runtime/\\*')]),
              ]),
            }),
          }),
          Match.objectLike({
            Action: 'ssm:PutParameter',
            Resource: Match.objectLike({
              'Fn::Join': Match.arrayWith([
                Match.arrayWith([Match.stringLikeRegexp('parameter/khatavani/dev/deploys/last-sha')]),
              ]),
            }),
          }),
        ]),
      },
    });
  });
});
