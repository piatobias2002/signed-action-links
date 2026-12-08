/* tiny test runner: check(name, fn) and a summary line */
let passed = 0, failed = 0;
module.exports = { check(name, fn) { try { fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); } },
  async acheck(name, fn) { try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); } },
  eq(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || 'expected') + ': ' + JSON.stringify(b) + ', got ' + JSON.stringify(a)); },
  ok(v, m) { if (!v) throw new Error(m || 'expected true'); },
  done() { console.log('\n' + passed + ' passed' + (failed ? ', ' + failed + ' failed' : '')); if (failed) process.exitCode = 1; } };
