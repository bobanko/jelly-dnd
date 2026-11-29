// A bit-exact picture of the simulation, so a machine can join a level where it stands instead
// of replaying every input since the start. It covers what hashState covers: the bodies, their
// soft lattices (kept in a WeakMap, so walked through world.soft) and the world, in that order;
// then any `extras` the caller adds (the game's shared effects), which may point into the world.
//
// The picture is plain JSON. Finite numbers travel as they are (JSON keeps every double
// exactly); everything else is an array tagged by its first item:
//   ['a', ...items]  array            ['o', key, value, ...]         plain object
//   ['m', k, v, ...] Map              ['O', 'Class', key, value, ...] class instance
//   ['s', ...items]  Set              ['t', 'Float32Array', ...]     typed array
//   ['r', n]         n-th object met before (shared or cyclic references)
//   ['n', 'NaN' | '-0' | 'Infinity' | '-Infinity']                  ['u'] undefined
// Functions and weak collections are left out, as in the hash.
//
// restoreState writes a picture into the receiving machine's own copy of the same level, in
// place: objects the game holds on to (players, crates, the world) stay the same objects.
// Objects the picture has that the receiver lacks are created; class instances must already
// be there, since they cannot be made from JSON.

function encodeNumber(value) {
  if (Number.isNaN(value)) return ['n', 'NaN'];
  if (Object.is(value, -0)) return ['n', '-0'];
  if (!Number.isFinite(value)) return ['n', value > 0 ? 'Infinity' : '-Infinity'];
  return value;
}
const NUMBERS = { NaN: NaN, '-0': -0, Infinity: Infinity, '-Infinity': -Infinity };

function encode(value, seen) {
  if (value === undefined) return ['u'];
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') return encodeNumber(value);
  if (typeof value !== 'object') return ['u'];
  const known = seen.get(value);
  if (known !== undefined) return ['r', known];
  seen.set(value, seen.size);
  if (ArrayBuffer.isView(value))
    return ['t', value.constructor.name, ...Array.from(value, encodeNumber)];
  if (Array.isArray(value)) return ['a', ...Array.from(value, (item) => encode(item, seen))];
  if (value instanceof Map) {
    const out = ['m'];
    for (const [key, item] of value) out.push(encode(key, seen), encode(item, seen));
    return out;
  }
  if (value instanceof Set) return ['s', ...Array.from(value, (item) => encode(item, seen))];
  const proto = Object.getPrototypeOf(value),
    out = proto === Object.prototype || proto === null ? ['o'] : ['O', value.constructor.name];
  for (const key in value) {
    const item = value[key];
    if (typeof item === 'function' || item instanceof WeakMap || item instanceof WeakSet) continue;
    out.push(key, encode(item, seen));
  }
  return out;
}

export function captureState(world, bodies, extras = {}) {
  const seen = new Map();
  return {
    bodies: encode(bodies, seen),
    soft: world.soft ? bodies.map((body) => encode(world.soft.get(body), seen)) : [],
    world: encode(world, seen),
    extras: Object.fromEntries(
      Object.entries(extras).map(([name, value]) => [name, encode(value, seen)]),
    ),
  };
}

// Decodes `data` into `current` where it can. `refs` lists the objects in the order the
// encoder met them; `used` keeps one receiving object from standing in for two of the picture.
function decode(current, data, refs, used) {
  if (!Array.isArray(data)) return data;
  const tag = data[0];
  if (tag === 'u') return undefined;
  if (tag === 'n') return NUMBERS[data[1]];
  if (tag === 'r') return refs[data[1]];
  const reuse = (test) => current && typeof current === 'object' && !used.has(current) && test();
  if (tag === 't') {
    const Type = globalThis[data[1]],
      values = data.slice(2).map((item) => (Array.isArray(item) ? NUMBERS[item[1]] : item)),
      out = reuse(() => current instanceof Type && current.length === values.length)
        ? current
        : new Type(values.length);
    out.set(values);
    used.add(out);
    refs.push(out);
    return out;
  }
  if (tag === 'a') {
    const out = reuse(() => Array.isArray(current)) ? current : [];
    used.add(out);
    refs.push(out);
    const before = out.slice();
    out.length = data.length - 1;
    for (let i = 1; i < data.length; i++) out[i - 1] = decode(before[i - 1], data[i], refs, used);
    return out;
  }
  if (tag === 'm') {
    const out = reuse(() => current instanceof Map) ? current : new Map(),
      before = new Map(out);
    used.add(out);
    refs.push(out);
    out.clear();
    for (let i = 1; i < data.length; i += 2) {
      const key = decode(undefined, data[i], refs, used);
      out.set(key, decode(before.get(key), data[i + 1], refs, used));
    }
    return out;
  }
  if (tag === 's') {
    const out = reuse(() => current instanceof Set) ? current : new Set();
    used.add(out);
    refs.push(out);
    out.clear();
    for (let i = 1; i < data.length; i++) out.add(decode(undefined, data[i], refs, used));
    return out;
  }
  const named = tag === 'O',
    start = named ? 2 : 1;
  let out;
  if (named) {
    if (!reuse(() => current.constructor?.name === data[1]))
      throw new Error('snapshot: no ' + data[1] + ' to restore into');
    out = current;
  } else {
    const plain = () => {
      const proto = Object.getPrototypeOf(current);
      return proto === Object.prototype || proto === null;
    };
    out = reuse(plain) ? current : {};
  }
  used.add(out);
  refs.push(out);
  const keys = new Set();
  for (let i = start; i < data.length; i += 2) {
    keys.add(data[i]);
    out[data[i]] = decode(out[data[i]], data[i + 1], refs, used);
  }
  // What the picture lacks is gone (the receiver's own functions and weak maps stay).
  for (const key of Object.keys(out)) {
    const item = out[key];
    if (!keys.has(key) && typeof item !== 'function' && !(item instanceof WeakMap)) delete out[key];
  }
  return out;
}

// extras: the same names as were captured, each the object to restore into.
export function restoreState(world, bodies, state, extras = {}) {
  const refs = [],
    used = new Set();
  decode(bodies, state.bodies, refs, used);
  if (world.soft)
    bodies.forEach((body, i) => decode(world.soft.get(body), state.soft[i], refs, used));
  decode(world, state.world, refs, used);
  for (const [name, data] of Object.entries(state.extras ?? {}))
    if (extras[name]) decode(extras[name], data, refs, used);
}
