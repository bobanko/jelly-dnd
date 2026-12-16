import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
const dir = new URL('./', import.meta.url);
const source = readFileSync(new URL('engine.js', dir), 'utf8');
const context = { window: {} };
runInNewContext(source, context);
const { model } = context.window.JellyDemo;
let count = 0;
for (const name of readdirSync(dir).filter(
  (name) => name.endsWith('.html') && name !== 'index.html',
)) {
  const source = readFileSync(new URL(name, dir), 'utf8');
  const config = JSON.parse(
    source.match(/<script id="demo-data" type="application\/json">([\s\S]*?)<\/script>/)[1],
  );
  if (config.switchOnly) {
    assert.equal(config.result, null);
    continue;
  }
  const m = model(config);
  const actual = m.solve();
  assert.equal(JSON.stringify(actual), JSON.stringify(config.result), name);
  if (actual.solution) {
    let state = m.initial;
    for (const action of actual.solution) {
      const [dx, dy] = m.directions.find((d) => d[2] === action.slice(1));
      const result = m.move(state, action[0] === 'A' ? 0 : 1, dx, dy);
      assert.ok(result.state, name + ' ' + action);
      state = result.state;
    }
    assert.ok(m.win(state), name);
  }
  console.log(name, actual.minMoves, actual.states, actual.softlocks);
  count++;
}
assert.equal(count, 13);
console.log('Verified ' + count + ' discrete models and one switch sketch.');
