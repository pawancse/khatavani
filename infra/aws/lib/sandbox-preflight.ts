import { record, records, region, stackName, text } from './sandbox-cost';

export type AwsRead = (service: string, operation: string, args: string[]) => unknown;

export class SandboxStackNotFound extends Error {}

export interface SandboxResources {
  readonly instanceId: string;
  readonly publicIp: string;
  readonly databaseEndpoint: string;
  readonly databasePort: string;
  readonly bucketName: string;
  readonly tableName: string;
  readonly repositoryUri: string;
}

function unique(values: Record<string, unknown>[], message: string): Record<string, unknown> {
  if (values.length !== 1) throw new Error(message);
  return values[0]!;
}

export function checkSandboxInfrastructure(
  read: AwsRead,
  expectedRole: string,
): SandboxResources | null {
  const match =
    /^arn:aws:iam::(\d{12}):role\/(?:[A-Za-z0-9+=,.@_-]+\/)*([A-Za-z0-9+=,.@_-]+)$/.exec(
      expectedRole,
    );
  if (!match) throw new Error('A valid sandbox read-role ARN is required.');
  const [, expectedAccount, roleName] = match;
  const identity = record(read('sts', 'get-caller-identity', []));
  if (
    identity['Account'] !== expectedAccount ||
    typeof identity['Arn'] !== 'string' ||
    !identity['Arn'].startsWith(`arn:aws:sts::${expectedAccount}:assumed-role/${roleName}/`) ||
    identity['Arn'].endsWith('/')
  ) {
    throw new Error('AWS identity does not match the sandbox read role.');
  }

  let response: Record<string, unknown>;
  try {
    response = record(read('cloudformation', 'describe-stacks', ['--stack-name', stackName]));
  } catch (error) {
    if (error instanceof SandboxStackNotFound) return null;
    throw error;
  }
  const stack = unique(records(response['Stacks']), 'Sandbox stack is missing or ambiguous.');
  const stackId = text(stack['StackId']);
  if (
    !stackId.startsWith(
      `arn:aws:cloudformation:${region}:${expectedAccount}:stack/${stackName}/`,
    ) ||
    stack['StackStatus'] !== 'CREATE_COMPLETE'
  ) {
    throw new Error('Sandbox stack identity or status is unexpected.');
  }
  const tags = records(stack['Tags']);
  for (const [key, value] of [
    ['Project', 'Khatavani'],
    ['Stage', 'sandbox'],
    ['ManagedBy', 'khatavani-sandbox-cli'],
  ]) {
    if (tags.filter((tag) => tag['Key'] === key && tag['Value'] === value).length !== 1) {
      throw new Error('Sandbox stack metadata is missing or ambiguous.');
    }
  }
  const outputs = records(stack['Outputs']);
  const output = (key: string, exported = false): string =>
    text(
      unique(
        outputs.filter((entry) => entry[exported ? 'ExportName' : 'OutputKey'] === key),
        'Required sandbox output is missing or ambiguous.',
      )['OutputValue'],
    );
  if (
    output('StageName') !== 'sandbox' ||
    output('Region') !== region ||
    output('StackName') !== stackName
  ) {
    throw new Error('Sandbox stack outputs do not match the expected stage or region.');
  }
  const instanceId = output('KhatavaniEc2InstanceId-sandbox', true);
  const endpoint = output('KhatavaniRdsEndpoint-sandbox', true);
  const port = output('KhatavaniRdsPort-sandbox', true);
  const bucketName = output('KhatavaniAssetsBucketName-sandbox', true);
  const tableName = output('KhatavaniLedgerTableName-sandbox', true);
  const repositoryUri = output('EcrRepositoryUri');
  const publicIp = output('KhatavaniEc2PublicIp-sandbox', true);
  const repositoryPrefix = `${expectedAccount}.dkr.ecr.${region}.amazonaws.com/`;
  if (
    !repositoryUri.startsWith(repositoryPrefix) ||
    !repositoryUri.slice(repositoryPrefix.length)
  ) {
    throw new Error('Sandbox image repository is outside the expected account or region.');
  }
  const repositoryName = repositoryUri.slice(repositoryPrefix.length);

  const listing = record(read('cloudformation', 'list-stack-resources', ['--stack-name', stackId]));
  const resources = records(listing['StackResourceSummaries']);
  const resource = (type: string): string => {
    const item = unique(
      resources.filter((entry) => entry['ResourceType'] === type),
      `Required sandbox resource ${type} is missing or ambiguous.`,
    );
    if (item['ResourceStatus'] !== 'CREATE_COMPLETE') {
      throw new Error(`Sandbox resource ${type} is not ready.`);
    }
    return text(item['PhysicalResourceId']);
  };
  if (
    resource('AWS::EC2::Instance') !== instanceId ||
    resource('AWS::S3::Bucket') !== bucketName ||
    resource('AWS::DynamoDB::Table') !== tableName ||
    resource('AWS::ECR::Repository') !== repositoryName
  ) {
    throw new Error('Sandbox outputs do not match the stack resources.');
  }
  const databaseId = resource('AWS::RDS::DBInstance');

  const instances = record(read('ec2', 'describe-instances', ['--instance-ids', instanceId]));
  const found = records(instances['Reservations']).flatMap((entry) => records(entry['Instances']));
  const instance = unique(found, 'Sandbox instance is missing or ambiguous.');
  if (instance['InstanceId'] !== instanceId) {
    throw new Error('Sandbox instance identity is unexpected.');
  }
  const instanceState = record(instance['State'])['Name'];
  if (instanceState === 'stopped' || instanceState === 'stopping') return null;
  if (instanceState !== 'running' || instance['PublicIpAddress'] !== publicIp) {
    throw new Error('Sandbox instance identity, public IP, or status is unexpected.');
  }
  const databases = record(
    read('rds', 'describe-db-instances', ['--db-instance-identifier', databaseId]),
  );
  const database = unique(
    records(databases['DBInstances']),
    'Sandbox database is missing or ambiguous.',
  );
  if (database['DBInstanceIdentifier'] !== databaseId || database['PubliclyAccessible'] !== false) {
    throw new Error('Sandbox database identity or network scope is unexpected.');
  }
  if (database['DBInstanceStatus'] === 'stopped' || database['DBInstanceStatus'] === 'stopping') {
    return null;
  }
  const databaseEndpoint = record(database['Endpoint']);
  if (
    database['DBInstanceStatus'] !== 'available' ||
    databaseEndpoint['Address'] !== endpoint ||
    String(databaseEndpoint['Port']) !== port
  ) {
    throw new Error('Sandbox database identity, availability, or network scope is unexpected.');
  }
  const managed = record(
    read('ssm', 'describe-instance-information', [
      '--filters',
      `Key=InstanceIds,Values=${instanceId}`,
    ]),
  );
  const agents = records(managed['InstanceInformationList']);
  if (agents.length === 0) return null;
  const agent = unique(agents, 'Sandbox SSM agent identity is ambiguous.');
  if (agent['InstanceId'] !== instanceId) throw new Error('Sandbox SSM agent identity is unexpected.');
  if (agent['PingStatus'] === 'ConnectionLost' || agent['PingStatus'] === 'Inactive') return null;
  if (agent['PingStatus'] !== 'Online') throw new Error('Sandbox SSM agent status is unexpected.');
  const repositories = record(
    read('ecr', 'describe-repositories', ['--repository-names', repositoryName]),
  );
  const repository = unique(
    records(repositories['repositories']),
    'Sandbox image repository is missing or ambiguous.',
  );
  if (repository['repositoryUri'] !== repositoryUri)
    throw new Error('Sandbox image repository does not match.');
  const table = record(
    record(read('dynamodb', 'describe-table', ['--table-name', tableName]))['Table'],
  );
  if (table['TableName'] !== tableName || table['TableStatus'] !== 'ACTIVE') {
    throw new Error('Sandbox ledger table is unavailable.');
  }
  return {
    instanceId,
    publicIp,
    databaseEndpoint: endpoint,
    databasePort: port,
    bucketName,
    tableName,
    repositoryUri,
  };
}
