import {
  approval,
  Cloud,
  inventoryHash,
  Inventory,
  provision,
  State,
  Store,
  teardown,
} from '../lib/sandbox-lifecycle';
import {
  deploymentEstimate,
  estimate,
  formatUsd,
  hash,
  microusd,
  offlineTemplate,
  record,
  records,
  region,
  runway,
  stackName,
  text,
} from '../lib/sandbox-cost';

const now = Date.parse('2026-12-21T23:00:00Z');
const account = '000000000000';
const template = offlineTemplate();
const report = { ...estimate(template, 8), operationId: 'test-operation' };

function inventory(): Inventory {
  return {
    stackId: `arn:aws:cloudformation:${region}:${account}:stack/${stackName}/test`,
    account,
    createdAt: new Date(now).toISOString(),
    volumeIds: ['vol-test'],
    resources: [
      { logicalId: 'Compute', physicalId: 'i-test', type: 'AWS::EC2::Instance' },
      { logicalId: 'Bucket', physicalId: 'test-bucket', type: 'AWS::S3::Bucket' },
    ],
    deployedTemplateSha256: report.templateSha256,
    operationId: report.operationId,
  };
}

function approved(action: 'up' | 'down', scopeSha256: string): Record<string, unknown> {
  return {
    action,
    stage: 'sandbox',
    region,
    account,
    scopeSha256,
    approved: true,
    accountVerified: true,
    pricingReviewed: true,
    syntheticOnlyVerified: true,
    ownershipVerified: true,
    approvedAt: new Date(now - 1000).toISOString(),
    expiresAt: new Date(now + 60000).toISOString(),
    acceptUnknownCosts: true,
    maxBaselineUsd: formatUsd(report.baselineMicrousd),
  };
}

function dependencies(): { cloud: jest.Mocked<Cloud>; store: jest.Mocked<Store> } {
  return {
    cloud: {
      inventory: jest.fn(),
      deploy: jest.fn(),
      destroy: jest.fn(),
      residuals: jest.fn(),
    },
    store: { read: jest.fn(), write: jest.fn() },
  };
}

describe('sandbox cost estimation', () => {
  it('compares the 730-hour sandbox scenario with $50 using exact USD amounts', () => {
    const scenario = deploymentEstimate(template, '2.3989');
    expect(scenario.report.hours).toBe(730);
    expect(scenario.totalMicrousd).toBe('37312900');
    expect(scenario.belowThreshold).toBe(true);
    expect(deploymentEstimate(template, '15.085999').belowThreshold).toBe(true);
    expect(deploymentEstimate(template, '15.086').belowThreshold).toBe(false);
    expect(deploymentEstimate(template, '16').belowThreshold).toBe(false);
    expect(() => deploymentEstimate(template, '-1')).toThrow('USD amount');
    expect(() => deploymentEstimate(template, 'invalid')).toThrow('USD amount');
  });

  it('refuses a monthly deployment estimate if the sandbox compute or database is missing or duplicated', () => {
    const changed = record(JSON.parse(JSON.stringify(template)));
    const resources = record(changed['Resources']);
    const database = Object.entries(resources).find(([, item]) =>
      record(item)['Type'] === 'AWS::RDS::DBInstance',
    );
    if (!database) throw new Error('Test template is missing its database.');
    delete resources[database[0]];
    expect(() => deploymentEstimate(changed, '0')).toThrow('exactly one');
    resources[database[0]] = database[1];
    resources['DuplicateDatabase'] = database[1];
    expect(() => deploymentEstimate(changed, '0')).toThrow('exactly one');
  });

  it('prices the approved synthesized resources using exact micro-USD and identifies unknowns', () => {
    const cost = estimate(template, 176);
    expect(cost.baselineMicrousd).toBe('8417623');
    expect(cost.items).toHaveLength(5);
    expect(cost.unknownCosts).toEqual(
      expect.arrayContaining([
        'AWS::S3::Bucket: usage-dependent charges are not included.',
        'AWS::ECR::Repository: usage-dependent charges are not included.',
        'Custom::S3AutoDeleteObjects: custom resource effects and charges are not included.',
      ]),
    );
    expect(cost.templateSha256).toBe(hash(template));
    expect(cost.pricingSources).toHaveLength(3);
    expect(estimate(template, 730).baselineMicrousd).toBe('34914000');
  });

  it('identifies unpriced effects of additional custom resources', () => {
    const changed = record(JSON.parse(JSON.stringify(template)));
    record(changed['Resources'])['Extra'] = { Type: 'Custom::UnpricedService' };
    expect(estimate(changed, 8).unknownCosts).toContain(
      'Custom::UnpricedService: custom resource effects and charges are not included.',
    );
  });

  it.each([0, -1, 731, 1.5, NaN])('rejects invalid hours %s', (hours) => {
    expect(() => estimate(template, hours)).toThrow('Hours');
  });

  it.each([
    ['AWS::EC2::Instance', 'InstanceType', 't3.large', 'compute'],
    ['AWS::RDS::DBInstance', 'DBInstanceClass', 'db.t3.small', 'RDS'],
    ['AWS::RDS::DBInstance', 'MultiAZ', true, 'RDS'],
    ['AWS::RDS::DBInstance', 'Engine', 'mysql', 'RDS'],
    ['AWS::RDS::DBInstance', 'AllocatedStorage', '30', 'RDS'],
    ['AWS::RDS::DBInstance', 'StorageType', 'gp3', 'RDS'],
  ])('rejects unpriced %s %s changes', (type, key, value, message) => {
    const changed = record(JSON.parse(JSON.stringify(template)));
    for (const resource of Object.values(record(changed['Resources']))) {
      const item = record(resource);
      if (item['Type'] === type) record(item['Properties'])[String(key)] = value;
    }
    expect(() => estimate(changed, 8)).toThrow(String(message));
  });

  it('refuses extra or non-disposable EC2 volumes and unsupported resources', () => {
    const changed = record(JSON.parse(JSON.stringify(template)));
    const resource = Object.values(record(changed['Resources']))
      .map(record)
      .find((item) => item['Type'] === 'AWS::EC2::Instance');
    const properties = record(record(resource)['Properties']);
    const devices = records(properties['BlockDeviceMappings']);
    record(devices[0]?.['Ebs'])['DeleteOnTermination'] = false;
    expect(() => estimate(changed, 8)).toThrow('root volume');
    properties['BlockDeviceMappings'] = [...devices, ...devices];
    expect(() => estimate(changed, 8)).toThrow('block device');
    expect(() => estimate({ Resources: { Extra: { Type: 'AWS::EC2::NatGateway' } } }, 8)).toThrow(
      'Unsupported',
    );
    expect(() => estimate({ Resources: {} }, 8)).toThrow('No priced');
  });

  it('canonicalizes scope hashes and rejects malformed metadata', () => {
    expect(hash({ b: 2, a: { d: 4, c: 3 } })).toBe(hash({ a: { c: 3, d: 4 }, b: 2 }));
    expect(() => record(null)).toThrow();
    expect(() => record([])).toThrow();
    expect(() => records({})).toThrow();
    expect(() => text(123)).toThrow();
    expect(() => text('')).toThrow();
    expect(records([{}])).toEqual([{}]);
  });

  it('uses remaining credits only for a clearly labeled baseline runway', () => {
    expect(microusd('100.123456')).toBe(100123456n);
    expect(microusd('100')).toBe(100000000n);
    expect(runway(report, '100', 8)).toBe('261');
    expect(runway(report, '0', 8)).toBe('0');
    for (const value of ['', '-1', '1.', '1.2.3', '1.0000001']) {
      expect(() => microusd(value)).toThrow();
    }
    expect(() => runway(report, '100', 25)).toThrow();
  });

  it('formats USD without rounding away approval precision or losing large integer amounts', () => {
    expect(formatUsd('382620')).toBe('0.382620');
    expect(formatUsd('1000000')).toBe('1.000000');
    expect(formatUsd('0')).toBe('0.000000');
    const large = '9007199254740993382620';
    expect(microusd(formatUsd(large))).toBe(BigInt(large));
  });
});

describe('sandbox lifecycle approval and provenance', () => {
  it('provisions a new stack only after approval and explicit confirmation', () => {
    const { cloud, store } = dependencies();
    cloud.inventory.mockReturnValueOnce(null).mockReturnValue(inventory());
    store.read.mockReturnValue(null);
    const confirm = jest.fn();
    expect(
      provision(cloud, store, report, account, approved('up', hash(report)), confirm, now).status,
    ).toBe('created');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(cloud.deploy.mock.calls).toHaveLength(1);
    expect(store.write.mock.calls).toContainEqual([expect.objectContaining({ status: 'created' })]);
  });

  it.each([
    ['action', 'down'],
    ['stage', 'dev'],
    ['region', 'ap-south-1'],
    ['account', 'different'],
    ['scopeSha256', 'different'],
    ['approved', false],
    ['accountVerified', false],
    ['pricingReviewed', false],
    ['syntheticOnlyVerified', false],
    ['ownershipVerified', false],
    ['approvedAt', 'invalid'],
    ['approvedAt', new Date(now + 1000).toISOString()],
    ['approvedAt', new Date(now - 86400001).toISOString()],
    ['expiresAt', 'invalid'],
    ['expiresAt', new Date(now).toISOString()],
    ['expiresAt', new Date(now + 86400000).toISOString()],
  ])('rejects invalid approval %s', (key, value) => {
    const input = approved('up', hash(report));
    input[String(key)] = value;
    expect(() => approval(input, 'up', account, hash(report), now)).toThrow();
  });

  it.each([
    ['acceptUnknownCosts', false],
    ['maxBaselineUsd', '0'],
    ['maxBaselineUsd', '0.382619'],
    ['maxBaselineUsd', 'invalid'],
    ['maxBaselineUsd', '-1'],
    ['maxBaselineUsd', '0.3826201'],
    ['maxBaselineUsd', '1e0'],
    ['maxBaselineUsd', 1],
    ['maxBaselineUsd', null],
  ])('refuses insufficient cost consent %s without writes', (key, value) => {
    const { cloud, store } = dependencies();
    const input = approved('up', hash(report));
    input[String(key)] = value;
    expect(() => provision(cloud, store, report, account, input, jest.fn(), now)).toThrow();
    expect(cloud.deploy.mock.calls).toHaveLength(0);
  });

  it('reports failed approval field names without exposing private values', () => {
    const input = {
      ...approved('up', hash(report)),
      account: 'PRIVATE_ACCOUNT_VALUE',
      scopeSha256: 'PRIVATE_SCOPE_VALUE',
      approved: 'true',
    };
    expect(() => approval(input, 'up', account, hash(report), now)).toThrow(
      'Failed fields: account, scopeSha256, approved.',
    );
    try {
      approval(input, 'up', account, hash(report), now);
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      expect(String(error)).not.toContain('PRIVATE_ACCOUNT_VALUE');
      expect(String(error)).not.toContain('PRIVATE_SCOPE_VALUE');
    }
  });

  it.each(['0.38262', '1', '9007199254740993.382620'])(
    'accepts a sufficient exact decimal USD allowance %s',
    (amount) => {
      const { cloud, store } = dependencies();
      cloud.inventory.mockReturnValueOnce(null).mockReturnValue(inventory());
      store.read.mockReturnValue(null);
      const input = { ...approved('up', hash(report)), maxBaselineUsd: amount };
      expect(provision(cloud, store, report, account, input, jest.fn(), now).status).toBe(
        'created',
      );
    },
  );

  it('preserves legacy integer allowances but refuses ambiguous or missing units', () => {
    const { cloud, store } = dependencies();
    cloud.inventory.mockReturnValueOnce(null).mockReturnValue(inventory());
    store.read.mockReturnValue(null);
    const input = approved('up', hash(report));
    delete input['maxBaselineUsd'];
    input['maxBaselineMicrousd'] = report.baselineMicrousd;
    expect(provision(cloud, store, report, account, input, jest.fn(), now).status).toBe('created');
    cloud.deploy.mockClear();
    for (const changed of [
      { ...input, maxBaselineUsd: '0.382620' },
      { ...input, maxBaselineMicrousd: '0.382620' },
      { ...input, maxBaselineMicrousd: undefined },
    ]) {
      expect(() => provision(cloud, store, report, account, changed, jest.fn(), now)).toThrow(
        'Approval',
      );
      expect(cloud.deploy.mock.calls).toHaveLength(0);
    }
  });

  it('refuses adoption and unresolved earlier resources', () => {
    const { cloud, store } = dependencies();
    cloud.inventory.mockReturnValue(inventory());
    expect(() =>
      provision(cloud, store, report, account, approved('up', hash(report)), jest.fn(), now),
    ).toThrow('already exists');
    cloud.inventory.mockReturnValue(null);
    store.read.mockReturnValue({
      ...inventory(),
      templateSha256: report.templateSha256,
      status: 'partial',
    });
    expect(() =>
      provision(cloud, store, report, account, approved('up', hash(report)), jest.fn(), now),
    ).toThrow('Unresolved');
  });

  it('records a provably new partial deployment, never an older foreign stack', () => {
    const { cloud, store } = dependencies();
    cloud.inventory.mockReturnValueOnce(null).mockReturnValue(inventory());
    store.read.mockReturnValue(null);
    cloud.deploy.mockImplementation(() => {
      throw new Error('CDK failed');
    });
    expect(() =>
      provision(cloud, store, report, account, approved('up', hash(report)), jest.fn(), now),
    ).toThrow('Provisioning failed');
    expect(store.write.mock.calls).toContainEqual([expect.objectContaining({ status: 'partial' })]);
    store.write.mockClear();
    cloud.inventory
      .mockReset()
      .mockReturnValueOnce(null)
      .mockReturnValue({
        ...inventory(),
        createdAt: new Date(now - 86400000).toISOString(),
      });
    expect(() =>
      provision(cloud, store, report, account, approved('up', hash(report)), jest.fn(), now),
    ).toThrow();
    expect(store.write.mock.calls).toHaveLength(0);
  });

  it('preserves the primary deployment failure when draft inventory inspection also fails', () => {
    const { cloud, store } = dependencies();
    store.read.mockReturnValue(null);
    cloud.inventory.mockReturnValueOnce(null).mockImplementation(() => {
      throw new Error('Unexecuted draft requires separately approved cleanup');
    });
    cloud.deploy.mockImplementation(() => {
      throw new Error('Prepared change set lacks required lifecycle tags');
    });
    expect(() =>
      provision(cloud, store, report, account, approved('up', hash(report)), jest.fn(), now),
    ).toThrow(
      'Provisioning failed: Prepared change set lacks required lifecycle tags. Inventory verification also failed: Unexecuted draft requires separately approved cleanup',
    );
    expect(store.write.mock.calls).toHaveLength(0);
  });

  it.each([
    null,
    { ...inventory(), deployedTemplateSha256: 'different' },
    { ...inventory(), createdAt: 'invalid' },
    { ...inventory(), account: 'different' },
    { ...inventory(), createdAt: new Date(now - 86400000).toISOString() },
  ])('rejects unverified post-deployment provenance', (value) => {
    const { cloud, store } = dependencies();
    store.read.mockReturnValue(null);
    cloud.inventory.mockReturnValueOnce(null).mockReturnValue(value);
    expect(() =>
      provision(cloud, store, report, account, approved('up', hash(report)), jest.fn(), now),
    ).toThrow('provenance');
    expect(store.write.mock.calls).toHaveLength(0);
  });
});

describe('sandbox teardown', () => {
  function setup(): { cloud: jest.Mocked<Cloud>; store: jest.Mocked<Store>; state: State } {
    const { cloud, store } = dependencies();
    const state: State = {
      ...inventory(),
      status: 'created',
      templateSha256: report.templateSha256,
    };
    store.read.mockReturnValue(state);
    cloud.inventory.mockReturnValueOnce(inventory()).mockReturnValue(null);
    cloud.residuals.mockReturnValue([]);
    return { cloud, store, state };
  }

  it('waits for scoped destruction and verifies residuals before persisting success', () => {
    const { cloud, store } = setup();
    const confirm = jest.fn();
    expect(
      teardown(cloud, store, account, approved('down', inventoryHash(inventory())), confirm, now)
        .status,
    ).toBe('deleted');
    expect(cloud.destroy.mock.calls).toContainEqual([
      inventory().stackId,
      inventoryHash(inventory()),
    ]);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(store.write.mock.calls).toContainEqual([expect.objectContaining({ status: 'deleted' })]);
  });

  it('keeps inventory active when destruction fails, residual charges remain, or confirmation is declined', () => {
    for (const failure of ['destroy', 'residual', 'confirm', 'stack']) {
      const { cloud, store } = setup();
      if (failure === 'destroy')
        cloud.destroy.mockImplementation(() => {
          throw new Error('delete failed');
        });
      if (failure === 'residual') cloud.residuals.mockReturnValue(['EBS volumes']);
      if (failure === 'stack') cloud.inventory.mockReset().mockReturnValue(inventory());
      const confirm = (): void => {
        if (failure === 'confirm') throw new Error('declined');
      };
      expect(() =>
        teardown(cloud, store, account, approved('down', inventoryHash(inventory())), confirm, now),
      ).toThrow();
      expect(store.write.mock.calls).toHaveLength(0);
    }
  });

  it('refuses missing/deleted state, changed scope, or wrong accounts before any destruction', () => {
    const { cloud, store, state } = setup();
    for (const value of [null, { ...state, status: 'deleted' as const }]) {
      store.read.mockReturnValue(value);
      expect(() => teardown(cloud, store, account, {}, jest.fn(), now)).toThrow('active');
    }
    store.read.mockReturnValue(state);
    for (const value of [
      null,
      { ...inventory(), stackId: 'other' },
      { ...inventory(), account: 'other' },
      { ...inventory(), volumeIds: ['other'] },
      { ...inventory(), deployedTemplateSha256: 'other' },
    ]) {
      cloud.inventory.mockReset().mockReturnValue(value);
      expect(() => teardown(cloud, store, account, {}, jest.fn(), now)).toThrow('differs');
    }
    expect(cloud.destroy.mock.calls).toHaveLength(0);
    expect(inventoryHash(inventory())).toBe(
      inventoryHash({
        ...inventory(),
        resources: [...inventory().resources].reverse(),
      }),
    );
  });
});
