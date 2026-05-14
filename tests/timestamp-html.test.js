const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const html = fs.readFileSync(require('node:path').join(__dirname, '..', 'timestamp.html'), 'utf8');

test('timestamp custom id config defaults to zero values in markup', () => {
  assert.match(html, /id="custom-shift"[^>]*value="0"/);
  assert.match(html, /id="custom-epoch"[^>]*value="0"/);
});
