const assert = require('node:assert/strict');
const test = require('node:test');

const { runChecks } = require('./sandbox-prerequisites.cjs');

test('checks only the intended Ohio read APIs and reports no resource identifiers', () => {
  const calls = [];
  const messages = [];
  const success = runChecks((args) => {
    calls.push(args);
    return { status: 0, stdout: '1\n' };
  }, (message) => messages.push(message));

  assert.equal(success, true);
  assert.deepEqual(calls.map((args) => args.slice(0, 2)), [
    ['ec2', 'describe-vpcs'],
    ['ec2', 'describe-instance-type-offerings'],
    ['rds', 'describe-orderable-db-instance-options'],
  ]);
  assert.ok(calls.every((args) => args.includes('us-east-2')));
  assert.ok(calls.every((args) => args.includes('json')));
  assert.ok(calls[0].includes('Name=is-default,Values=true'));
  assert.ok(calls[1].includes('Name=instance-type,Values=t3.small'));
  assert.ok(calls[2].includes('db.t3.micro'));
  assert.ok(calls[2].some((arg) => arg.includes("'16.'")));
  assert.equal(messages.filter((message) => message.startsWith('PASS:')).length, 3);
  assert.match(messages.at(-1), /do not guarantee quota or capacity/);
});

test('fails closed for missing resources and unexpected responses', () => {
  const responses = ['0', 'not-a-count', '1'];
  const messages = [];
  const success = runChecks(
    () => ({ status: 0, stdout: responses.shift() }),
    (message) => messages.push(message),
  );

  assert.equal(success, false);
  assert.match(messages[0], /not found/);
  assert.match(messages[1], /unexpected AWS response/);
  assert.match(messages[2], /^PASS:/);
  assert.doesNotMatch(messages.join('\n'), /not-a-count/);
});

test('reports AWS errors without exposing sensitive diagnostics and continues checks', () => {
  const messages = [];
  let call = 0;
  const success = runChecks(() => {
    call += 1;
    return call === 1
      ? { status: 254, stderr: 'An error occurred (AccessDenied) while accessing private-resource' }
      : { status: 0, stdout: '1' };
  }, (message) => messages.push(message));

  assert.equal(success, false);
  assert.equal(call, 3);
  assert.match(messages[0], /AWS CLI failed \(AccessDenied\)/);
  assert.doesNotMatch(messages.join('\n'), /private-resource/);
});

test('fails when the AWS CLI cannot start', () => {
  const messages = [];
  assert.equal(runChecks(
    () => ({ status: null, error: new Error('private-detail') }),
    (message) => messages.push(message),
  ), false);
  assert.match(messages[0], /AWS CLI failed/);
  assert.doesNotMatch(messages.join('\n'), /private-detail/);
});
