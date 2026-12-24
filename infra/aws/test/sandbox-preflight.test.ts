import { AwsRead, checkSandboxInfrastructure, SandboxStackNotFound } from '../lib/sandbox-preflight';

const account = '000000000000';
const role = `arn:aws:iam::${account}:role/sandbox/read-role`;
const instanceId = 'i-0123456789abcdef0';
const databaseId = 'sandbox-db';
const bucketName = 'sandbox-assets';
const tableName = 'sandbox-ledger';
const repositoryName = 'sandbox-image';
const repositoryUri = `${account}.dkr.ecr.us-east-2.amazonaws.com/${repositoryName}`;
const endpoint = 'sandbox-db.example.test';
const publicIp = '192.0.2.1';
const stackId = `arn:aws:cloudformation:us-east-2:${account}:stack/KhatavaniStack-sandbox/example`;

function fixture() {
  const outputs = [
    { OutputKey: 'StageName', OutputValue: 'sandbox' },
    { OutputKey: 'Region', OutputValue: 'us-east-2' },
    { OutputKey: 'StackName', OutputValue: 'KhatavaniStack-sandbox' },
    { OutputKey: 'EcrRepositoryUri', OutputValue: repositoryUri },
    ...[
      ['Ec2InstanceId', instanceId],
      ['Ec2PublicIp', publicIp],
      ['RdsEndpoint', endpoint],
      ['RdsPort', '5432'],
      ['AssetsBucketName', bucketName],
      ['LedgerTableName', tableName],
    ].map(([name, value]) => ({
      ExportName: `Khatavani${name}-sandbox`,
      OutputValue: value,
    })),
  ];
  const resources = [
    ['AWS::EC2::Instance', instanceId],
    ['AWS::RDS::DBInstance', databaseId],
    ['AWS::S3::Bucket', bucketName],
    ['AWS::DynamoDB::Table', tableName],
    ['AWS::ECR::Repository', repositoryName],
  ].map(([type, id]) => ({
    ResourceType: type,
    PhysicalResourceId: id,
    ResourceStatus: 'CREATE_COMPLETE',
  }));
  const stack = {
    StackId: stackId,
    StackStatus: 'CREATE_COMPLETE',
    Tags: [
      { Key: 'Project', Value: 'Khatavani' },
      { Key: 'Stage', Value: 'sandbox' },
      { Key: 'ManagedBy', Value: 'khatavani-sandbox-cli' },
    ],
    Outputs: outputs,
  };
  const database = {
    DBInstanceIdentifier: databaseId,
    DBInstanceStatus: 'available',
    PubliclyAccessible: false,
    Endpoint: { Address: endpoint, Port: 5432 },
  };
  const agent = { InstanceId: instanceId, PingStatus: 'Online' };
  const instance = { InstanceId: instanceId, PublicIpAddress: publicIp, State: { Name: 'running' } };
  const responses: Record<string, unknown> = {
    'sts:get-caller-identity': {
      Account: account,
      Arn: `arn:aws:sts::${account}:assumed-role/read-role/example-session`,
    },
    'cloudformation:describe-stacks': { Stacks: [stack] },
    'cloudformation:list-stack-resources': { StackResourceSummaries: resources },
    'ec2:describe-instances': {
      Reservations: [{
        Instances: [instance],
      }],
    },
    'ssm:describe-instance-information': { InstanceInformationList: [agent] },
    'rds:describe-db-instances': { DBInstances: [database] },
    'ecr:describe-repositories': { repositories: [{ repositoryUri }] },
    'dynamodb:describe-table': { Table: { TableName: tableName, TableStatus: 'ACTIVE' } },
  };
  const read = jest.fn<ReturnType<AwsRead>, Parameters<AwsRead>>((service, operation) => {
    const key = `${service}:${operation}`;
    if (!(key in responses)) throw new Error(`Unexpected AWS request ${key}`);
    return responses[key];
  });
  return { read, outputs, resources, stack, database, agent, instance, responses };
}

describe('read-only sandbox discovery', () => {
  it('resolves and checks the existing sandbox without issuing write operations', () => {
    const { read } = fixture();
    expect(checkSandboxInfrastructure(read, role)).toEqual({
      instanceId,
      publicIp,
      databaseEndpoint: endpoint,
      databasePort: '5432',
      bucketName,
      tableName,
      repositoryUri,
    });
    expect(read.mock.calls.map(([service, operation]) => `${service}:${operation}`)).toEqual([
      'sts:get-caller-identity',
      'cloudformation:describe-stacks',
      'cloudformation:list-stack-resources',
      'ec2:describe-instances',
      'rds:describe-db-instances',
      'ssm:describe-instance-information',
      'ecr:describe-repositories',
      'dynamodb:describe-table',
    ]);
  });

  it('rejects a different AWS account before selecting a stack', () => {
    const { read } = fixture();
    expect(() =>
      checkSandboxInfrastructure(read, 'arn:aws:iam::111111111111:role/read-role'),
    ).toThrow('identity');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('rejects credentials for a different role in the same account', () => {
    const { read } = fixture();
    expect(() =>
      checkSandboxInfrastructure(read, `arn:aws:iam::${account}:role/other-role`),
    ).toThrow('identity');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('rejects ambiguous outputs and mismatched stack resources', () => {
    const ambiguous = fixture();
    ambiguous.outputs.push({ ...ambiguous.outputs[0]! });
    expect(() => checkSandboxInfrastructure(ambiguous.read, role)).toThrow('ambiguous');

    const mismatch = fixture();
    mismatch.resources[0]!.PhysicalResourceId = 'i-11111111111111111';
    expect(() => checkSandboxInfrastructure(mismatch.read, role)).toThrow('do not match');
  });

  it('rejects a stack that is not a completed sandbox creation', () => {
    const { read, stack } = fixture();
    stack.StackStatus = 'UPDATE_COMPLETE';
    expect(() => checkSandboxInfrastructure(read, role)).toThrow('identity or status');
  });

  it('skips deployment when the sandbox agent is absent or offline', () => {
    const absent = fixture();
    absent.responses['ssm:describe-instance-information'] = { InstanceInformationList: [] };
    expect(checkSandboxInfrastructure(absent.read, role)).toBeNull();
    for (const status of ['ConnectionLost', 'Inactive']) {
      const { read, agent } = fixture();
      agent.PingStatus = status;
      expect(checkSandboxInfrastructure(read, role)).toBeNull();
    }
  });

  it('fails on ambiguous, mismatched, or unknown agent state', () => {
    const duplicate = fixture();
    duplicate.responses['ssm:describe-instance-information'] = {
      InstanceInformationList: [duplicate.agent, duplicate.agent],
    };
    expect(() => checkSandboxInfrastructure(duplicate.read, role)).toThrow('ambiguous');
    const mismatch = fixture();
    mismatch.agent.InstanceId = 'i-11111111111111111';
    expect(() => checkSandboxInfrastructure(mismatch.read, role)).toThrow('identity');
    const unknown = fixture();
    unknown.agent.PingStatus = 'Unexpected';
    expect(() => checkSandboxInfrastructure(unknown.read, role)).toThrow('status');
  });

  it('reports an absent sandbox stack as not running after verifying the account', () => {
    const { read } = fixture();
    read.mockImplementationOnce(() => ({
      Account: account,
      Arn: `arn:aws:sts::${account}:assumed-role/read-role/example-session`,
    })).mockImplementationOnce(() => { throw new SandboxStackNotFound('missing'); });
    expect(checkSandboxInfrastructure(read, role)).toBeNull();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('reports stopped compute or database as not running without treating unknown states as stopped', () => {
    for (const state of ['stopped', 'stopping']) {
      const compute = fixture();
      compute.instance.State.Name = state;
      expect(checkSandboxInfrastructure(compute.read, role)).toBeNull();
      expect(compute.read).not.toHaveBeenCalledWith('ssm', expect.anything(), expect.anything());

      const database = fixture();
      database.database.DBInstanceStatus = state;
      expect(checkSandboxInfrastructure(database.read, role)).toBeNull();
      expect(database.read).not.toHaveBeenCalledWith('ecr', expect.anything(), expect.anything());
    }
    const unknown = fixture();
    unknown.instance.State.Name = 'pending';
    expect(() => checkSandboxInfrastructure(unknown.read, role)).toThrow('status');
    const publicDatabase = fixture();
    publicDatabase.database.PubliclyAccessible = true;
    publicDatabase.database.DBInstanceStatus = 'stopped';
    expect(() => checkSandboxInfrastructure(publicDatabase.read, role)).toThrow('network scope');
  });

  it('rejects a public IP that no longer matches the running instance', () => {
    const { read, outputs } = fixture();
    const ip = outputs.find(
      (entry) => 'ExportName' in entry && entry.ExportName === 'KhatavaniEc2PublicIp-sandbox',
    );
    if (!ip) throw new Error('Fixture is missing the public IP output.');
    ip.OutputValue = '192.0.2.2';
    expect(() => checkSandboxInfrastructure(read, role)).toThrow('public IP');
  });

  it('rejects a public or unexpectedly unavailable database', () => {
    const { read, database } = fixture();
    database.PubliclyAccessible = true;
    expect(() => checkSandboxInfrastructure(read, role)).toThrow('database');
    database.PubliclyAccessible = false;
    database.DBInstanceStatus = 'failed';
    expect(() => checkSandboxInfrastructure(read, role)).toThrow('database');
  });

  it('surfaces read failures instead of reporting discovery success', () => {
    const { read, responses } = fixture();
    delete responses['dynamodb:describe-table'];
    expect(() => checkSandboxInfrastructure(read, role)).toThrow('Unexpected AWS request');
  });
});
