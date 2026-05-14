(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TimestampCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function decodeCustomIdTimestamp(idInput, options) {
    const config = options || {};
    const unit = config.unit || 'seconds';
    const shiftBits = Number(config.shiftBits || 0);
    const epoch = Number(config.epoch || 0);

    if (!['seconds', 'milliseconds'].includes(unit)) {
      throw new Error('Invalid unit configuration.');
    }
    if (!Number.isInteger(shiftBits) || shiftBits < 0) {
      throw new Error('Invalid shiftBits configuration.');
    }
    if (!Number.isFinite(epoch)) {
      throw new Error('Invalid epoch configuration.');
    }

    const raw = String(idInput || '').trim();
    if (!/^\d+$/.test(raw)) {
      throw new Error('Invalid ID input.');
    }

    const id = BigInt(raw);
    const shifted = shiftBits > 0 ? id >> BigInt(shiftBits) : id;
    const extractedValue = Number(shifted);
    if (!Number.isSafeInteger(extractedValue)) {
      throw new Error('Decoded value exceeds safe integer range.');
    }

    const timestampValue = extractedValue + epoch;
    const timestampMs = unit === 'seconds' ? timestampValue * 1000 : timestampValue;
    return {
      extractedValue,
      timestampValue,
      timestampMs,
      date: new Date(timestampMs),
    };
  }

  return {
    decodeCustomIdTimestamp,
  };
});
