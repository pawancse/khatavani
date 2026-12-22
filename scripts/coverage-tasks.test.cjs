const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { verifyCoverageTasks } = require('./verify-coverage-tasks.cjs');

function fixture(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'khatavani-coverage-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const names = ['@khatavani/api', '@khatavani/gst-utils'];
  [path.join('services', 'api'), path.join('packages', 'gst-utils')].forEach((workspace, index) => {
    fs.mkdirSync(path.join(root, workspace), { recursive: true });
    fs.writeFileSync(
      path.join(root, workspace, 'package.json'),
      JSON.stringify({ name: names[index], scripts: { 'test:coverage': options.command ?? 'jest --coverage' } }),
    );
  });
  const tasks = names.map((name) => ({ taskId: `${name}#test:coverage`, command: 'jest --coverage' }));
  const directory = path.join(root, 'node_modules', 'turbo', 'bin');
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(
    path.join(directory, 'turbo'),
    options.failure
      ? 'process.exitCode = 1;'
      : `process.stdout.write(${JSON.stringify(JSON.stringify({ tasks: options.tasks ?? tasks }))});`,
  );
  return root;
}

test('accepts the actual executable API and GST coverage task plan', (t) => {
  assert.deepEqual(verifyCoverageTasks(fixture(t)), ['@khatavani/api', '@khatavani/gst-utils']);
});

test('refuses missing, duplicate, or non-executable required tasks', (t) => {
  for (const tasks of [
    [],
    [{ taskId: '@khatavani/api#test:coverage', command: 'jest --coverage' }],
    [
      { taskId: '@khatavani/api#test:coverage', command: '<NONEXISTENT>' },
      { taskId: '@khatavani/gst-utils#test:coverage', command: 'jest --coverage' },
    ],
    [
      { taskId: '@khatavani/api#test:coverage', command: 'jest --coverage' },
      { taskId: '@khatavani/api#test:coverage', command: 'jest --coverage' },
    ],
  ]) {
    assert.throws(() => verifyCoverageTasks(fixture(t, { tasks })), /missing, ambiguous, or non-executable/);
  }
});

test('refuses missing coverage, echo placeholders, and passWithNoTests', (t) => {
  for (const command of ['', 'echo jest --coverage', 'jest', 'jest --coverage --passWithNoTests']) {
    assert.throws(() => verifyCoverageTasks(fixture(t, { command })), /real Jest coverage task/);
  }
});

test('fails closed when task planning fails or produces an invalid shape', (t) => {
  assert.throws(() => verifyCoverageTasks(fixture(t, { failure: true })), /Unable to inspect/);
  assert.throws(() => verifyCoverageTasks(fixture(t, { tasks: {} })), /plan is invalid/);
});
