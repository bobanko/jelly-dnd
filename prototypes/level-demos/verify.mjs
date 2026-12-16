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
  if (config.objectPortals) {
    const run = (moves) => {
      let state = m.initial;
      for (const action of moves) {
        const [dx, dy] = m.directions.find((d) => d[2] === action.slice(1));
        const result = m.move(state, action[0] === 'A' ? 0 : 1, dx, dy);
        assert.ok(result.state, action);
        state = result.state;
      }
      return state;
    };
    const push = ['B↑', 'B←', 'B↑', 'B→', 'B→'];
    assert.equal(run(push).o[0], 3);
    const blocked = run(['A→', 'A→', 'A→', 'A←', ...push]);
    assert.equal(blocked.o[0], 8);
    assert.equal(blocked.objectWait[0], true);
    const released = m.move(blocked, 0, 1, 0).state;
    assert.equal(released.o[0], 3);
    assert.equal(released.objectWait[0], false);
    const without = model({ ...config, objects: [] }).solve();
    assert.equal(without.minMoves, 8);
    assert.equal(without.softlocks, 0);
  }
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
assert.equal(count, 14);
console.log('Verified ' + count + ' discrete models and one switch sketch.');
