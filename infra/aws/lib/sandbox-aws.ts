import { hash, record, records, region, stackName, text } from './sandbox-cost';
import { Cloud, inventoryHash, Inventory, Resource } from './sandbox-lifecycle';

export interface Result {
  status: number;
  stdout: string;
  stderr: string;
}

export type Execute = (program: 'aws' | 'cdk', args: string[]) => Result;

const lifecycleTags = [
  ['Project', 'Khatavani'],
  ['Stage', 'sandbox'],
  ['ManagedBy', 'khatavani-sandbox-cli'],
] as const;

export class SandboxAws implements Cloud {
  constructor(
    private readonly execute: Execute,
    private readonly account: string,
    private readonly operationId?: string,
  ) {}

  call(
    service: string,
    operation: string,
    args: string[] = [],
    missing?: string,
  ): Record<string, unknown> | null {
    const result = this.execute('aws', [service, operation, ...args]);
    if (result.status !== 0) {
      if (missing && result.stderr.includes(missing)) return null;
      throw new Error(
        `AWS ${service} ${operation} failed (exit ${result.status}); no success assumed.`,
      );
    }
    return result.stdout.trim() ? record(JSON.parse(result.stdout)) : {};
  }

  inventory(): Inventory | null {
    const response = this.call(
      'cloudformation',
      'describe-stacks',
      ['--stack-name', stackName],
      'does not exist',
    );
    if (!response) return null;
    const stacks = records(response['Stacks']);
    if (stacks.length !== 1) throw new Error('Sandbox stack selection is ambiguous.');
    const stack = record(stacks[0]);
    const stackId = text(stack['StackId']);
    if (
      !stackId.startsWith(`arn:aws:cloudformation:${region}:${this.account}:stack/${stackName}/`)
    ) {
      throw new Error('Stack account, region, or name is outside the sandbox scope.');
    }
    if (stack['StackStatus'] === 'REVIEW_IN_PROGRESS') {
      throw new Error(
        'An unexecuted sandbox change set already exists. Verify its ownership and resource inventory, then obtain separate approval to clean up the draft before retrying; automatic adoption is forbidden.',
      );
    }
    const tags = records(stack['Tags']);
    const operationId = text(tags.find((tag) => tag['Key'] === 'LifecycleRun')?.['Value']);
    for (const [key, value] of lifecycleTags) {
      if (!tags.some((tag) => tag['Key'] === key && tag['Value'] === value)) {
        throw new Error('Stack lacks expected lifecycle metadata; adoption is forbidden.');
      }
    }
    const resourceResponse = this.call('cloudformation', 'list-stack-resources', [
      '--stack-name',
      stackId,
    ]);
    const resources: Resource[] = records(record(resourceResponse)['StackResourceSummaries'])
      .filter((resource) => typeof resource['PhysicalResourceId'] === 'string')
      .map((resource) => ({
        logicalId: text(resource['LogicalResourceId']),
        physicalId: text(resource['PhysicalResourceId']),
        type: text(resource['ResourceType']),
      }));
    if (resources.some((resource) => resource.type === 'AWS::CloudFormation::Stack')) {
      throw new Error('Nested stacks are outside the supported teardown scope.');
    }
    const volumeIds: string[] = [];
    for (const resource of resources.filter((item) => item.type === 'AWS::EC2::Instance')) {
      const instances = this.call('ec2', 'describe-instances', [
        '--filters',
        `Name=instance-id,Values=${resource.physicalId}`,
      ]);
      for (const reservation of records(record(instances)['Reservations'])) {
        for (const instance of records(reservation['Instances'])) {
          for (const device of records(instance['BlockDeviceMappings'])) {
            const ebs = record(device['Ebs']);
            if (ebs['DeleteOnTermination'] !== true) {
              throw new Error(
                'A sandbox volume would survive termination; reconcile before teardown.',
              );
            }
            volumeIds.push(text(ebs['VolumeId']));
          }
        }
        const addresses = record(
          this.call('ec2', 'describe-addresses', [
            '--filters',
            `Name=instance-id,Values=${resource.physicalId}`,
          ]),
        );
        if (records(addresses['Addresses']).length) {
          throw new Error(
            'An independently allocated public IP is attached; reconcile ownership before teardown.',
          );
        }
      }
    }
    const templateResponse = record(
      this.call('cloudformation', 'get-template', [
        '--stack-name',
        stackId,
        '--template-stage',
        'Original',
      ]),
    );
    const body: unknown = templateResponse['TemplateBody'];
    const template = record(typeof body === 'string' ? JSON.parse(body) : body);
    if (
      Object.values(record(template['Resources'])).some((value) =>
        ['Retain', 'Snapshot'].includes(String(record(value)['DeletionPolicy'])),
      )
    ) {
      throw new Error(
        'Sandbox template contains retained resources or snapshots; reconcile scope first.',
      );
    }
    return {
      stackId,
      account: this.account,
      createdAt: text(stack['CreationTime']),
      resources,
      volumeIds,
      deployedTemplateSha256: hash(template),
      operationId,
    };
  }

  deploy(): void {
    if (!this.operationId) throw new Error('A unique approved provisioning operation is required.');
    const startedAt = Date.now();
    const changeSetName = `khatavani-${this.operationId}`;
    const requiredTags = [...lifecycleTags, ['LifecycleRun', this.operationId] as const];
    const result = this.execute('cdk', [
      'deploy',
      stackName,
      '--method',
      'prepare-change-set',
      '--change-set-name',
      changeSetName,
      '--require-approval',
      'never',
      '--context',
      'stageName=sandbox',
      ...requiredTags.flatMap(([key, value]) => ['--tags', `${key}=${value}`]),
    ]);
    if (result.status !== 0) throw new Error(`CDK deployment failed (exit ${result.status}).`);
    const changeSet = record(
      this.call('cloudformation', 'describe-change-set', [
        '--stack-name',
        stackName,
        '--change-set-name',
        changeSetName,
      ]),
    );
    const stacks = records(
      record(this.call('cloudformation', 'describe-stacks', ['--stack-name', stackName]))['Stacks'],
    );
    const pending = record(stacks[0]);
    const id = text(changeSet['StackId']);
    const changeSetTags = records(changeSet['Tags']);
    const createdAt =
      typeof pending['CreationTime'] === 'string' ? Date.parse(pending['CreationTime']) : NaN;
    if (
      stacks.length !== 1 ||
      pending['StackStatus'] !== 'REVIEW_IN_PROGRESS' ||
      pending['StackId'] !== id ||
      !id.startsWith(`arn:aws:cloudformation:${region}:${this.account}:stack/${stackName}/`) ||
      !Number.isFinite(createdAt) ||
      createdAt < startedAt - 60000 ||
      !requiredTags.every(([key, value]) =>
        changeSetTags.some((tag) => tag['Key'] === key && tag['Value'] === value),
      ) ||
      changeSet['Status'] !== 'CREATE_COMPLETE' ||
      changeSet['ExecutionStatus'] !== 'AVAILABLE' ||
      !records(changeSet['Changes']).length ||
      records(changeSet['Changes']).some(
        (change) => record(change['ResourceChange'])['Action'] !== 'Add',
      )
    ) {
      throw new Error(
        'Prepared change set is not a uniquely owned new-stack creation; it was not executed.',
      );
    }
    const changeSetId = text(changeSet['ChangeSetId']);
    if (
      !changeSetId.startsWith(
        `arn:aws:cloudformation:${region}:${this.account}:changeSet/${changeSetName}/`,
      )
    ) {
      throw new Error('Prepared change set is outside the approved operation.');
    }
    const resourceResponse = record(
      this.call('cloudformation', 'list-stack-resources', ['--stack-name', id]),
    );
    if (records(resourceResponse['StackResourceSummaries']).length) {
      throw new Error(
        'Prepared sandbox stack already has resources; the change set was not executed.',
      );
    }
    this.call('cloudformation', 'execute-change-set', [
      '--stack-name',
      id,
      '--change-set-name',
      changeSetId,
    ]);
    this.call('cloudformation', 'wait', ['stack-create-complete', '--stack-name', id]);
  }

  destroy(stackId: string, scopeSha256: string): void {
    const inventory = this.inventory();
    if (!inventory || inventory.stackId !== stackId || inventoryHash(inventory) !== scopeSha256) {
      throw new Error('Sandbox changed before deletion.');
    }
    this.providerLogs(inventory);
    this.call('cloudformation', 'delete-stack', ['--stack-name', stackId]);
    this.call('cloudformation', 'wait', ['stack-delete-complete', '--stack-name', stackId]);
    for (const name of this.providerLogs(inventory)) {
      this.call('logs', 'delete-log-group', ['--log-group-name', name]);
    }
  }

  private providerLogs(inventory: Inventory): string[] {
    const names: string[] = [];
    for (const resource of inventory.resources.filter(
      (item) => item.type === 'AWS::Lambda::Function',
    )) {
      const name = `/aws/lambda/${resource.physicalId}`;
      const response = record(
        this.call('logs', 'describe-log-groups', ['--log-group-name-prefix', name]),
      );
      for (const group of records(response['logGroups']).filter(
        (item) => item['logGroupName'] === name,
      )) {
        if (
          typeof group['creationTime'] !== 'number' ||
          group['creationTime'] < Date.parse(inventory.createdAt)
        ) {
          throw new Error(
            'Provider log ownership is uncertain; logs were retained and may incur charges.',
          );
        }
        names.push(name);
      }
    }
    return names;
  }

  residuals(inventory: Inventory): string[] {
    const remaining = new Set<string>();
    const summaries = record(
      this.call('cloudformation', 'list-stack-resources', ['--stack-name', inventory.stackId]),
    );
    if (
      records(summaries['StackResourceSummaries']).some(
        (value) => value['ResourceStatus'] === 'DELETE_SKIPPED',
      )
    ) {
      remaining.add('retained stack resources');
    }
    for (const resource of inventory.resources) {
      const id = resource.physicalId;
      if (resource.type === 'AWS::EC2::Instance') {
        const response = record(
          this.call('ec2', 'describe-instances', ['--filters', `Name=instance-id,Values=${id}`]),
        );
        if (
          records(response['Reservations']).some((reservation) =>
            records(reservation['Instances']).some(
              (instance) => record(instance['State'])['Name'] !== 'terminated',
            ),
          )
        ) {
          remaining.add('EC2 instances/public IPv4');
        }
      } else if (resource.type === 'AWS::RDS::DBInstance') {
        const instances = record(
          this.call('rds', 'describe-db-instances', [
            '--filters',
            `Name=db-instance-id,Values=${id}`,
          ]),
        );
        const snapshots = record(
          this.call('rds', 'describe-db-snapshots', ['--db-instance-identifier', id]),
        );
        const backups = record(
          this.call('rds', 'describe-db-instance-automated-backups', [
            '--filters',
            `Name=db-instance-id,Values=${id}`,
          ]),
        );
        if (
          records(instances['DBInstances']).length ||
          records(snapshots['DBSnapshots']).length ||
          records(backups['DBInstanceAutomatedBackups']).length
        )
          remaining.add('RDS instances/snapshots/backups');
      } else if (resource.type === 'AWS::S3::Bucket') {
        if (this.call('s3api', 'head-bucket', ['--bucket', id], '(404)'))
          remaining.add('S3 buckets/object versions');
      } else if (resource.type === 'AWS::DynamoDB::Table') {
        if (
          this.call('dynamodb', 'describe-table', ['--table-name', id], 'ResourceNotFoundException')
        )
          remaining.add('DynamoDB');
        const backups = record(this.call('dynamodb', 'list-backups', ['--table-name', id]));
        if (records(backups['BackupSummaries']).length) remaining.add('DynamoDB backups');
      } else if (resource.type === 'AWS::ECR::Repository') {
        if (
          this.call(
            'ecr',
            'describe-repositories',
            ['--repository-names', id],
            'RepositoryNotFoundException',
          )
        )
          remaining.add('ECR images');
      } else if (resource.type === 'AWS::Logs::LogGroup') {
        const logs = record(
          this.call('logs', 'describe-log-groups', ['--log-group-name-prefix', id]),
        );
        if (records(logs['logGroups']).some((log) => log['logGroupName'] === id))
          remaining.add('CloudWatch logs');
      } else if (resource.type === 'AWS::Lambda::Function') {
        const name = `/aws/lambda/${id}`;
        const logs = record(
          this.call('logs', 'describe-log-groups', ['--log-group-name-prefix', name]),
        );
        if (records(logs['logGroups']).some((log) => log['logGroupName'] === name))
          remaining.add('Lambda provider logs');
      }
    }
    if (inventory.volumeIds.length) {
      const volumes = record(
        this.call('ec2', 'describe-volumes', [
          '--filters',
          `Name=volume-id,Values=${inventory.volumeIds.join(',')}`,
        ]),
      );
      if (records(volumes['Volumes']).length) remaining.add('EBS volumes');
      const snapshots = record(
        this.call('ec2', 'describe-snapshots', [
          '--owner-ids',
          'self',
          '--filters',
          `Name=volume-id,Values=${inventory.volumeIds.join(',')}`,
        ]),
      );
      if (records(snapshots['Snapshots']).length) remaining.add('EBS snapshots');
    }
    return [...remaining];
  }
}
