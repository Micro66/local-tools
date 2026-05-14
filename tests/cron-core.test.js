process.env.TZ = 'UTC';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  parseCronExpression,
  describeExpression,
  nextRuns,
  composeExpression,
  parseFieldToGenerator,
} = require('../cron-core.js');

test('parses standard 5-field cron with step minutes', () => {
  const parsed = parseCronExpression('*/5 * * * *');
  assert.equal(parsed.valid, true);
  assert.equal(parsed.family, 'cron');
  assert.equal(parsed.fieldCount, 5);
  assert.equal(parsed.fields.minute.kind, 'step');
  assert.equal(parsed.fields.minute.step, 5);
  assert.match(describeExpression(parsed), /每 5 分钟执行一次/);
});

test('parses quartz weekday schedule with unspecified day-of-month', () => {
  const parsed = parseCronExpression('0 30 9 ? * MON-FRI');
  assert.equal(parsed.valid, true);
  assert.equal(parsed.family, 'quartz');
  assert.equal(parsed.fieldCount, 6);
  assert.equal(parsed.fields.dayOfMonth.kind, 'unspecified');
  assert.equal(parsed.fields.dayOfWeek.kind, 'range');
  assert.match(describeExpression(parsed), /每周一至周五 09:30:00 执行/);
});

test('validates illegal quartz day field combination', () => {
  const parsed = parseCronExpression('0 0 10 15 * MON', 'quartz');
  assert.equal(parsed.valid, false);
  assert.match(parsed.errors.join(' '), /day-of-month.*day-of-week/i);
});

test('supports quartz special tokens in parser and description', () => {
  const lastDay = parseCronExpression('0 0 0 L * ?');
  assert.equal(lastDay.valid, true);
  assert.match(describeExpression(lastDay), /每月最后一天 00:00:00 执行/);

  const nearestWeekday = parseCronExpression('0 0 9 15W * ?');
  assert.equal(nearestWeekday.valid, true);
  assert.equal(nearestWeekday.fields.dayOfMonth.kind, 'nearestWeekday');

  const nthWeekday = parseCronExpression('0 0 10 ? * 2#1');
  assert.equal(nthWeekday.valid, true);
  assert.equal(nthWeekday.fields.dayOfWeek.kind, 'nthWeekday');
});

test('computes upcoming runs for weekday quartz schedule', () => {
  const runs = nextRuns('0 30 9 ? * MON-FRI', {
    count: 3,
    from: new Date('2026-05-15T09:29:00'),
  });
  assert.deepEqual(
    runs.map(item => item.date.toISOString()),
    [
      '2026-05-15T09:30:00.000Z',
      '2026-05-18T09:30:00.000Z',
      '2026-05-19T09:30:00.000Z',
    ],
  );
});

test('composes expression from generator state and parses it back', () => {
  const expression = composeExpression({
    family: 'quartz',
    fieldCount: 6,
    fields: {
      second: { kind: 'value', value: '0' },
      minute: { kind: 'value', value: '30' },
      hour: { kind: 'value', value: '9' },
      dayOfMonth: { kind: 'unspecified' },
      month: { kind: 'any' },
      dayOfWeek: { kind: 'range', start: 'MON', end: 'FRI' },
      year: { kind: 'any' },
    },
  });
  assert.equal(expression, '0 30 9 ? * MON-FRI');
  const parsed = parseCronExpression(expression);
  assert.equal(parsed.valid, true);
});

test('falls back to raw generator mode for unsupported combinations', () => {
  const parsed = parseCronExpression('0 0 0 L-3 * ?');
  assert.equal(parsed.valid, true);
  const generator = parseFieldToGenerator(parsed.fields.dayOfMonth, 'dayOfMonth');
  assert.equal(generator.type, 'raw');
  assert.equal(generator.raw, 'L-3');
});
