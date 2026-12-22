import { CostReport, hash, microusd, record, region, text } from './sandbox-cost';

export interface Resource {
  logicalId: string;
  physicalId: string;
  type: string;
}

export interface Inventory {
  stackId: string;
  account: string;
  createdAt: string;
  resources: Resource[];
  volumeIds: string[];
  deployedTemplateSha256: string;
  operationId: string;
}

export interface State extends Inventory {
  templateSha256: string;
  status: 'created' | 'deleted' | 'partial';
}

export interface Cloud {
  inventory(): Inventory | null;
  deploy(): void;
  destroy(stackId: string, scopeSha256: string): void;
  residuals(inventory: Inventory): string[];
}

export interface Store {
  read(): State | null;
  write(state: State): void;
}

export function inventoryHash(inventory: Inventory): string {
  return hash({
    stackId: inventory.stackId,
    resources: [...inventory.resources].sort((a, b) => a.logicalId.localeCompare(b.logicalId)),
    volumeIds: [...inventory.volumeIds].sort(),
    deployedTemplateSha256: inventory.deployedTemplateSha256,
    operationId: inventory.operationId,
  });
}

export function approval(
  value: unknown,
  action: 'up' | 'down',
  account: string,
  scopeHash: string,
  now = Date.now(),
): void {
  const input = record(value);
  const required = {
    action,
    stage: 'sandbox',
    region,
    account,
    scopeSha256: scopeHash,
    approved: true,
    accountVerified: true,
    pricingReviewed: true,
    syntheticOnlyVerified: true,
    ownershipVerified: true,
  };
  const mismatches = Object.entries(required)
    .filter(([key, expected]) => input[key] !== expected)
    .map(([key]) => key);
  if (mismatches.length) {
    throw new Error(
      `Private approval does not verify this action, account, scope, pricing, ownership, and synthetic-only data. Failed fields: ${mismatches.join(', ')}.`,
    );
  }
  const approvedAt = Date.parse(text(input['approvedAt']));
  const expiresAt = Date.parse(text(input['expiresAt']));
  if (
    !Number.isFinite(approvedAt) ||
    !Number.isFinite(expiresAt) ||
    approvedAt > now ||
    now - approvedAt > 86400000 ||
    expiresAt <= now ||
    expiresAt > approvedAt + 86400000
  ) {
    throw new Error('Approval must be current and expire within 24 hours.');
  }
}

export function provision(
  cloud: Cloud,
  store: Store,
  report: CostReport,
  account: string,
  privateApproval: unknown,
  confirm: () => void,
  now = Date.now(),
): State {
  approval(privateApproval, 'up', account, hash(report), now);
  if (!report.operationId)
    throw new Error('A live, uniquely identified provisioning report is required.');
  const input = record(privateApproval);
  const usdAllowance = input['maxBaselineUsd'];
  const legacyAllowance = input['maxBaselineMicrousd'];
  let maximum: bigint;
  if (usdAllowance !== undefined) {
    if (legacyAllowance !== undefined) {
      throw new Error(
        'Approval must specify only one baseline allowance; do not mix USD and micro-USD.',
      );
    }
    maximum = microusd(text(usdAllowance));
  } else {
    if (typeof legacyAllowance !== 'string' || !/^\d+$/.test(legacyAllowance)) {
      throw new Error(
        'Approval requires maxBaselineUsd as a decimal string, or a legacy integer maxBaselineMicrousd.',
      );
    }
    maximum = BigInt(legacyAllowance);
  }
  if (input['acceptUnknownCosts'] !== true || maximum < BigInt(report.baselineMicrousd)) {
    throw new Error(
      'Approval must accept unknown costs and cover the baseline; this is not a spending cap.',
    );
  }
  if (cloud.inventory())
    throw new Error('Sandbox stack already exists; no adoption or in-place update is allowed.');
  const previous = store.read();
  if (previous && previous.status !== 'deleted') {
    throw new Error('Unresolved sandbox state exists. Reconcile it before provisioning.');
  }
  confirm();
  try {
    cloud.deploy();
  } catch (error) {
    let partial: Inventory | null;
    try {
      partial = cloud.inventory();
    } catch (inspectionError) {
      throw new Error(
        `Provisioning failed: ${error instanceof Error ? error.message : 'Unknown provisioning error'}. Inventory verification also failed: ${inspectionError instanceof Error ? inspectionError.message : 'Unknown inspection error'}`,
        { cause: new AggregateError([error, inspectionError]) },
      );
    }
    if (
      partial &&
      partial.operationId === report.operationId &&
      partial.account === account &&
      Date.parse(partial.createdAt) >= now - 60000
    ) {
      store.write({ ...partial, templateSha256: report.templateSha256, status: 'partial' });
    }
    throw new Error(
      `Provisioning failed: ${error instanceof Error ? error.message : 'Unknown provisioning error'}; any recorded partial stack requires separately approved cleanup.`,
      { cause: error },
    );
  }
  const inventory = cloud.inventory();
  if (
    !inventory ||
    inventory.account !== account ||
    !Number.isFinite(Date.parse(inventory.createdAt)) ||
    Date.parse(inventory.createdAt) < now - 60000 ||
    inventory.deployedTemplateSha256 !== report.templateSha256
  ) {
    throw new Error(
      'Cannot establish provenance of the new sandbox stack. Stop and reconcile privately.',
    );
  }
  if (inventory.operationId !== report.operationId)
    throw new Error('Stack was not created by this approved provisioning operation.');
  const state: State = { ...inventory, templateSha256: report.templateSha256, status: 'created' };
  store.write(state);
  return state;
}

export function teardown(
  cloud: Cloud,
  store: Store,
  account: string,
  privateApproval: unknown,
  confirm: () => void,
  now = Date.now(),
): State {
  const state = store.read();
  if (!state || state.status === 'deleted')
    throw new Error('No active script-owned sandbox inventory exists.');
  const current = cloud.inventory();
  if (
    !current ||
    current.stackId !== state.stackId ||
    current.account !== account ||
    state.account !== account ||
    inventoryHash(current) !== inventoryHash(state)
  ) {
    throw new Error(
      'Live stack differs from the private ownership inventory. Stop and reconcile; tags alone are insufficient.',
    );
  }
  approval(privateApproval, 'down', account, inventoryHash(current), now);
  confirm();
  cloud.destroy(current.stackId, inventoryHash(current));
  const remaining = cloud.residuals(current);
  if (cloud.inventory() || remaining.length) {
    throw new Error(
      `Teardown incomplete; possible charges remain. Residual categories: ${remaining.join(', ') || 'CloudFormation stack'}.`,
    );
  }
  const deleted: State = { ...state, status: 'deleted' };
  store.write(deleted);
  return deleted;
}
