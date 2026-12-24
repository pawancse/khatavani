import { deploymentEstimate, formatUsd, offlineTemplate } from '../lib/sandbox-cost';

export function main(args: readonly string[]): number {
  if (args.length !== 0 && (args.length !== 2 || args[0] !== '--monthly-usage-usd' || !args[1])) {
    throw new Error('Usage: sandbox:deployment-estimate [--monthly-usage-usd AMOUNT]');
  }
  const result = deploymentEstimate(offlineTemplate(), args[1] ?? '2.3989');
  process.stdout.write(
    `Sandbox 730-hour monthly scenario: baseline $${formatUsd(result.report.baselineMicrousd)}, ` +
    `assumed additional usage $${formatUsd(result.usageMicrousd)}, ` +
    `total $${formatUsd(result.totalMicrousd)}. ` +
    `Baseline pricing snapshot: ${result.report.pricingAsOf}.\n` +
    'This is not a complete bill, spending cap, or deployment authorization. ' +
    'Unknown costs, current prices, account usage, and required approvals must be checked separately.\n',
  );
  if (!result.belowThreshold) {
    process.stderr.write('Sandbox monthly scenario reaches or exceeds $50; deployment handoff stopped.\n');
    return 1;
  }
  return 0;
}

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : 'Sandbox estimate failed.'}\n`,
    );
    process.exitCode = 1;
  }
}
