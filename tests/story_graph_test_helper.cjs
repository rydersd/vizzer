'use strict';
// Tiny test runner shared by the story-graph Node tests.
// test(name, fn): prints "PASS <name>" or "FAIL <name>: <message>".
// Only names containing process.argv[2] run when it is given.
// The process exits 1 if any test fails (or if the filter matches nothing).
const filter = process.argv[2] || '';
let chain = Promise.resolve();
let ran = 0;
let failed = 0;
let registered = 0;

function test(name, fn) {
  registered += 1;
  if (filter && !name.includes(filter)) return;
  chain = chain.then(async () => {
    ran += 1;
    try {
      await fn();
      console.log('PASS ' + name);
    } catch (err) {
      failed += 1;
      process.exitCode = 1;
      console.log('FAIL ' + name + ': ' + (err && err.message ? err.message : String(err)));
    }
  });
}

process.on('beforeExit', () => {
  if (filter && ran === 0) {
    console.log('FAIL no test name contains "' + filter + '" (' + registered + ' registered)');
    process.exitCode = 1;
  }
});

module.exports = { test };
