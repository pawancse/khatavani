const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const workspaces = [path.join('services', 'api'), path.join('packages', 'gst-utils')];

function verifyCoverageTasks(root = path.resolve(__dirname, '..')) {
  const required = workspaces.map((workspace) => {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, workspace, 'package.json'), 'utf8'));
    const command = manifest.scripts?.['test:coverage'];
    if (
      typeof manifest.name !== 'string' ||
      typeof command !== 'string' ||
      !/^jest\s/.test(command) ||
      !/(?:^|\s)--coverage(?:\s|$)/.test(command) ||
      /--passWithNoTests/.test(command)
    ) {
      throw new Error(`${workspace} must define a real Jest coverage task without passWithNoTests.`);
    }
    return { name: manifest.name, command };
  });
  const result = spawnSync(
    process.execPath,
    [path.join(root, 'node_modules', 'turbo', 'bin', 'turbo'), 'run', 'test:coverage', '--dry=json'],
    { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
  );
  if (result.error || result.status !== 0) {
    throw new Error('Unable to inspect the coverage task plan; tests must not be reported as passed.');
  }
  const plan = JSON.parse(result.stdout);
  if (!Array.isArray(plan.tasks)) throw new Error('Coverage task plan is invalid.');
  for (const expected of required) {
    const tasks = plan.tasks.filter((task) => task?.taskId === `${expected.name}#test:coverage`);
    if (tasks.length !== 1 || tasks[0].command !== expected.command) {
      throw new Error(`Coverage task is missing, ambiguous, or non-executable: ${expected.name}.`);
    }
  }
  return required.map(({ name }) => name);
}

if (require.main === module) {
  try {
    const names = verifyCoverageTasks();
    process.stdout.write(`Verified executable coverage tasks: ${names.join(', ')}.\n`);
  } catch (error) {
    process.stderr.write(`Coverage verification failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = { verifyCoverageTasks };
