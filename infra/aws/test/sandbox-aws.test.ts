import { Execute, Result, SandboxAws } from '../lib/sandbox-aws';
import { hash, record, region, stackName } from '../lib/sandbox-cost';
import { inventoryHash, Inventory } from '../lib/sandbox-lifecycle';

const account = '000000000000';
const stackId = `arn:aws:cloudformation:${region}:${account}:stack/${stackName}/test`;
const template = { Resources: { Compute: { Type: 'AWS::EC2::Instance' } } };
const resource = {
  LogicalResourceId: 'Compute',
  PhysicalResourceId: 'i-test',
  ResourceType: 'AWS::EC2::Instance',
};
const stack = {
  StackId: stackId,
  StackStatus: 'CREATE_COMPLETE',
  CreationTime: new Date().toISOString(),
  Tags: [
    { Key: 'Project', Value: 'Khatavani' },
    { Key: 'Stage', Value: 'sandbox' },
    { Key: 'ManagedBy', Value: 'khatavani-sandbox-cli' },
    { Key: 'LifecycleRun', Value: 'test-operation' },
  ],
};

function success(value: unknown): Result {
  return { status: 0, stdout: JSON.stringify(value), stderr: '' };
}

function fixture(): { execute: jest.MockedFunction<Execute>; aws: SandboxAws } {
  let prepared = false;
  const execute = jest.fn<ReturnType<Execute>, Parameters<Execute>>((program, args) => {
    if (program === 'cdk') {
      prepared = true;
      return success({});
    }
    if (args[1] === 'describe-stacks')
      return success({
        Stacks: [prepared ? { ...stack, StackStatus: 'REVIEW_IN_PROGRESS', Tags: [] } : stack],
      });
    if (args[1] === 'describe-change-set')
      return success({
        StackId: stackId,
        ChangeSetId: `arn:aws:cloudformation:${region}:${account}:changeSet/khatavani-test-operation/test`,
        Status: 'CREATE_COMPLETE',
        ExecutionStatus: 'AVAILABLE',
        Tags: stack.Tags,
        Changes: [{ ResourceChange: { Action: 'Add' } }],
      });
    if (args[1] === 'execute-change-set') prepared = false;
    if (args[1] === 'list-stack-resources')
      return success({ StackResourceSummaries: prepared ? [] : [resource] });
    if (args[1] === 'get-template') return success({ TemplateBody: template });
    if (args[1] === 'describe-addresses') return success({ Addresses: [] });
    if (args[1] === 'describe-instances')
      return success({
        Reservations: [
          {
            Instances: [
              {
                State: { Name: 'terminated' },
                BlockDeviceMappings: [
                  {
                    Ebs: { VolumeId: 'vol-test', DeleteOnTermination: true },
                  },
                ],
              },
            ],
          },
        ],
      });
    return success({});
  });
  return { execute, aws: new SandboxAws(execute, account, 'test-operation') };
}

describe('sandbox AWS resource discovery', () => {
  it('discovers scoped resource and volume identities without logging them', () => {
    const { aws } = fixture();
    const inventory = aws.inventory();
    expect(inventory).toEqual({
      stackId,
      account,
      createdAt: stack.CreationTime,
      volumeIds: ['vol-test'],
      resources: [{ logicalId: 'Compute', physicalId: 'i-test', type: 'AWS::EC2::Instance' }],
      deployedTemplateSha256: hash(template),
      operationId: 'test-operation',
    });
  });

  it('distinguishes missing resources from permission failures and malformed responses', () => {
    const { aws, execute } = fixture();
    execute.mockReturnValueOnce({ status: 1, stdout: '', stderr: 'Stack does not exist' });
    expect(aws.inventory()).toBeNull();
    execute.mockReturnValueOnce({ status: 1, stdout: '', stderr: 'AccessDenied' });
    expect(() => aws.inventory()).toThrow('failed');
    execute.mockReturnValueOnce({ status: 0, stdout: '{broken', stderr: '' });
    expect(() => aws.inventory()).toThrow();
    execute.mockReturnValueOnce({ status: 0, stdout: '', stderr: '' });
    expect(aws.call('cloudformation', 'wait')).toEqual({});
  });

  it.each([
    { Stacks: [] },
    { Stacks: [stack, stack] },
    { Stacks: [{ ...stack, StackId: 'arn:aws:cloudformation:other:other:stack/other/test' }] },
    { Stacks: [{ ...stack, Tags: [{ Key: 'LifecycleRun', Value: 'test' }] }] },
  ])('refuses ambiguous or foreign stack metadata', (response) => {
    const { aws, execute } = fixture();
    execute.mockReturnValueOnce(success(response));
    expect(() => aws.inventory()).toThrow();
  });

  it('refuses nested stacks, retained volumes, and retained/snapshotted resources', () => {
    const { aws, execute } = fixture();
    execute.mockReturnValueOnce(success({ Stacks: [stack] })).mockReturnValueOnce(
      success({
        StackResourceSummaries: [{ ...resource, ResourceType: 'AWS::CloudFormation::Stack' }],
      }),
    );
    expect(() => aws.inventory()).toThrow('Nested');
    execute
      .mockReturnValueOnce(success({ Stacks: [stack] }))
      .mockReturnValueOnce(success({ StackResourceSummaries: [resource] }))
      .mockReturnValueOnce(
        success({
          Reservations: [
            { Instances: [{ BlockDeviceMappings: [{ Ebs: { DeleteOnTermination: false } }] }] },
          ],
        }),
      );
    expect(() => aws.inventory()).toThrow('volume');
    execute
      .mockReturnValueOnce(success({ Stacks: [stack] }))
      .mockReturnValueOnce(success({ StackResourceSummaries: [] }))
      .mockReturnValueOnce(
        success({
          TemplateBody: JSON.stringify({ Resources: { Bucket: { DeletionPolicy: 'Retain' } } }),
        }),
      );
    expect(() => aws.inventory()).toThrow('retained');
  });

  it('uses CDK only for the explicitly approved sandbox and scopes deletion by stack ARN', () => {
    const { aws, execute } = fixture();
    aws.deploy();
    expect(execute).toHaveBeenCalledWith(
      'cdk',
      expect.arrayContaining([
        stackName,
        'LifecycleRun=test-operation',
        'Project=Khatavani',
        'Stage=sandbox',
        'ManagedBy=khatavani-sandbox-cli',
      ]),
    );
    const cdkArgs = execute.mock.calls.find(([program]) => program === 'cdk')![1];
    expect(cdkArgs.filter((argument) => argument === '--tags')).toHaveLength(4);
    for (const value of [
      'Project=Khatavani',
      'Stage=sandbox',
      'ManagedBy=khatavani-sandbox-cli',
      'LifecycleRun=test-operation',
    ]) {
      expect(cdkArgs[cdkArgs.indexOf(value) - 1]).toBe('--tags');
    }
    aws.destroy(stackId, inventoryHash(aws.inventory()!));
    expect(execute).toHaveBeenCalledWith('aws', [
      'cloudformation',
      'delete-stack',
      '--stack-name',
      stackId,
    ]);
    expect(execute).toHaveBeenCalledWith('aws', [
      'cloudformation',
      'wait',
      'stack-delete-complete',
      '--stack-name',
      stackId,
    ]);
    execute.mockReturnValueOnce({ status: 1, stdout: '', stderr: 'failed' });
    expect(() => aws.deploy()).toThrow('failed');
    expect(() => new SandboxAws(execute, account).deploy()).toThrow('unique');
  });

  it('refuses drift immediately before destruction', () => {
    const { aws, execute } = fixture();
    expect(() => aws.destroy(stackId, 'different')).toThrow('changed');
    expect(execute.mock.calls.some(([, args]) => args.includes('delete-stack'))).toBe(false);
  });

  it('never executes a prepared update of an existing stack', () => {
    const { aws, execute } = fixture();
    const original = execute.getMockImplementation()!;
    execute.mockImplementation((program, args) =>
      args[1] === 'describe-stacks'
        ? success({ Stacks: [{ ...stack, StackStatus: 'CREATE_COMPLETE' }] })
        : original(program, args),
    );
    expect(() => aws.deploy()).toThrow('not executed');
    expect(execute.mock.calls.some(([, args]) => args.includes('execute-change-set'))).toBe(false);
  });

  it('refuses an existing untagged draft with an actionable error before adoption or writes', () => {
    const { aws, execute } = fixture();
    execute.mockReturnValueOnce(
      success({ Stacks: [{ ...stack, StackStatus: 'REVIEW_IN_PROGRESS', Tags: [] }] }),
    );
    expect(() => aws.inventory()).toThrow('separate approval');
    expect(execute.mock.calls).toHaveLength(1);
  });

  it.each(['LifecycleRun', 'Project', 'Stage', 'ManagedBy'])(
    'never executes a prepared create missing its %s change-set tag',
    (key) => {
      const { aws, execute } = fixture();
      const original = execute.getMockImplementation()!;
      execute.mockImplementation((program, args) => {
        const result = original(program, args);
        if (args[1] !== 'describe-change-set') return result;
        return success({
          ...record(JSON.parse(result.stdout)),
          Tags: stack.Tags.filter((tag) => tag.Key !== key),
        });
      });
      expect(() => aws.deploy()).toThrow('not executed');
      expect(execute.mock.calls.some(([, args]) => args.includes('execute-change-set'))).toBe(
        false,
      );
    },
  );

  it.each(['invalid', new Date(Date.now() - 86400000).toISOString(), null])(
    'never executes a prepared create with uncertain or old stack creation time %s',
    (createdAt) => {
      const { aws, execute } = fixture();
      const original = execute.getMockImplementation()!;
      execute.mockImplementation((program, args) => {
        const result = original(program, args);
        if (args[1] !== 'describe-stacks') return result;
        return success({
          Stacks: [
            { ...stack, StackStatus: 'REVIEW_IN_PROGRESS', Tags: [], CreationTime: createdAt },
          ],
        });
      });
      expect(() => aws.deploy()).toThrow('not executed');
      expect(execute.mock.calls.some(([, args]) => args.includes('execute-change-set'))).toBe(
        false,
      );
    },
  );

  it('never executes a prepared create if the draft already contains resources', () => {
    const { aws, execute } = fixture();
    const original = execute.getMockImplementation()!;
    execute.mockImplementation((program, args) =>
      args[1] === 'list-stack-resources'
        ? success({ StackResourceSummaries: [resource] })
        : original(program, args),
    );
    expect(() => aws.deploy()).toThrow('already has resources');
    expect(execute.mock.calls.some(([, args]) => args.includes('execute-change-set'))).toBe(false);
  });

  it('deletes only provider logs created during this approved sandbox lifetime', () => {
    for (const older of [false, true]) {
      const { aws, execute } = fixture();
      const original = execute.getMockImplementation()!;
      execute.mockImplementation((program, args) => {
        if (args[1] === 'list-stack-resources') {
          return success({
            StackResourceSummaries: [
              {
                ...resource,
                ResourceType: 'AWS::Lambda::Function',
                PhysicalResourceId: 'sandbox-provider',
              },
            ],
          });
        }
        if (args[1] === 'describe-log-groups') {
          return success({
            logGroups: [
              {
                logGroupName: '/aws/lambda/sandbox-provider',
                creationTime: Date.parse(stack.CreationTime) + (older ? -1000 : 1000),
              },
            ],
          });
        }
        return original(program, args);
      });
      const inventory = aws.inventory()!;
      if (older) expect(() => aws.destroy(stackId, inventoryHash(inventory))).toThrow('ownership');
      else aws.destroy(stackId, inventoryHash(inventory));
      expect(execute.mock.calls.some(([, args]) => args.includes('delete-log-group'))).toBe(!older);
      expect(aws.residuals({ ...inventory, volumeIds: [] })).toContain('Lambda provider logs');
    }
  });
});

describe('post-teardown residual verification', () => {
  const types = [
    'AWS::EC2::Instance',
    'AWS::RDS::DBInstance',
    'AWS::S3::Bucket',
    'AWS::DynamoDB::Table',
    'AWS::ECR::Repository',
    'AWS::Logs::LogGroup',
  ];
  const inventory: Inventory = {
    stackId,
    account,
    createdAt: stack.CreationTime,
    volumeIds: ['vol-test'],
    resources: types.map((type) => ({ type, logicalId: type, physicalId: 'test-resource' })),
    deployedTemplateSha256: hash(template),
    operationId: 'test-operation',
  };

  function residualFixture(
    exists: boolean,
    automatedBackups: Record<string, unknown>[] = [],
  ): {
    aws: SandboxAws;
    execute: jest.MockedFunction<Execute>;
  } {
    const execute = jest.fn<ReturnType<Execute>, Parameters<Execute>>((_program, args) => {
      switch (args[1]) {
        case 'list-stack-resources':
          return success({
            StackResourceSummaries: exists ? [{ ResourceStatus: 'DELETE_SKIPPED' }] : [],
          });
        case 'describe-instances':
          return success({
            Reservations: [{ Instances: [{ State: { Name: exists ? 'running' : 'terminated' } }] }],
          });
        case 'describe-db-instances':
          return success({ DBInstances: exists ? [{}] : [] });
        case 'describe-db-snapshots':
          return success({ DBSnapshots: [] });
        case 'describe-db-instance-automated-backups':
          return args.includes('--db-instance-identifier')
            ? { status: 254, stdout: '', stderr: 'DBInstanceAutomatedBackupNotFound' }
            : success({ DBInstanceAutomatedBackups: automatedBackups });
        case 'head-bucket':
          return exists ? success({}) : { status: 1, stdout: '', stderr: '(404)' };
        case 'describe-table':
          return exists
            ? success({})
            : { status: 1, stdout: '', stderr: 'ResourceNotFoundException' };
        case 'describe-repositories':
          return exists
            ? success({})
            : { status: 1, stdout: '', stderr: 'RepositoryNotFoundException' };
        case 'describe-log-groups':
          return success({ logGroups: exists ? [{ logGroupName: 'test-resource' }] : [] });
        case 'describe-volumes':
          return success({ Volumes: exists ? [{}] : [] });
        case 'describe-snapshots':
          return success({ Snapshots: exists ? [{}] : [] });
        case 'list-backups':
          return success({ BackupSummaries: exists ? [{}] : [] });
        default:
          throw new Error('Unexpected AWS call.');
      }
    });
    return { execute, aws: new SandboxAws(execute, account) };
  }

  it('reports all retained billable categories without deleting out-of-scope resources', () => {
    const { aws, execute } = residualFixture(true);
    expect(aws.residuals(inventory)).toEqual([
      'retained stack resources',
      'EC2 instances/public IPv4',
      'RDS instances/snapshots/backups',
      'S3 buckets/object versions',
      'DynamoDB',
      'DynamoDB backups',
      'ECR images',
      'CloudWatch logs',
      'EBS volumes',
      'EBS snapshots',
    ]);
    expect(execute.mock.calls.some(([, args]) => args.includes('delete-stack'))).toBe(false);
  });

  it('confirms absence and surfaces missing read permissions rather than assuming cleanup succeeded', () => {
    const { aws, execute } = residualFixture(false);
    expect(aws.residuals(inventory)).toEqual([]);
    execute.mockReturnValueOnce({ status: 1, stdout: '', stderr: 'AccessDenied' });
    expect(() => aws.residuals(inventory)).toThrow('failed');
  });

  it('detects retained automated backups after the database instance is deleted', () => {
    const { aws } = residualFixture(false, [
      { DBInstanceIdentifier: 'test-resource', Status: 'retained' },
    ]);
    expect(aws.residuals(inventory)).toEqual(['RDS instances/snapshots/backups']);
  });

  it.each(['AccessDenied', 'ExpiredToken', 'DBInstanceAutomatedBackupNotFound'])(
    'does not treat a failed filtered automated-backup read (%s) as absence',
    (error) => {
      const { aws, execute } = residualFixture(false);
      const original = execute.getMockImplementation();
      if (!original) throw new Error('Residual fixture implementation is missing.');
      execute.mockImplementation((program, args) =>
        args[1] === 'describe-db-instance-automated-backups'
          ? { status: 254, stdout: '', stderr: error }
          : original(program, args),
      );
      expect(() => aws.residuals(inventory)).toThrow(
        'AWS rds describe-db-instance-automated-backups failed',
      );
    },
  );
});
