const test = require('node:test');
const assert = require('node:assert/strict');

const { decodeCustomIdTimestamp } = require('../timestamp-core.js');

test('decodes custom id timestamp with seconds epoch and shift bits', () => {
  const encodedSeconds = 1710000000 - 515483463;
  const id = String(BigInt(encodedSeconds) << 22n);
  const result = decodeCustomIdTimestamp(id, {
    shiftBits: 22,
    epoch: 515483463,
    unit: 'seconds',
  });

  assert.equal(result.timestampMs, 1710000000 * 1000);
  assert.equal(result.extractedValue, encodedSeconds);
});

test('decodes custom id timestamp with millisecond epoch and no shift', () => {
  const result = decodeCustomIdTimestamp('1710000000000', {
    shiftBits: 0,
    epoch: 0,
    unit: 'milliseconds',
  });

  assert.equal(result.timestampMs, 1710000000000);
  assert.equal(result.timestampValue, 1710000000000);
});

test('rejects invalid custom id input', () => {
  assert.throws(
    () => decodeCustomIdTimestamp('abc', { shiftBits: 22, epoch: 0, unit: 'seconds' }),
    /invalid id/i,
  );
});

test('rejects invalid unit configuration', () => {
  assert.throws(
    () => decodeCustomIdTimestamp('1', { shiftBits: 0, epoch: 0, unit: 'minutes' }),
    /unit/i,
  );
});
