// Discrete archive model, independent from the production game.
(function (root) {
  'use strict';
  const directions = [
    [0, -1, '↑'],
    [1, 0, '→'],
    [0, 1, '↓'],
    [-1, 0, '←'],
  ];
  function model(c) {
    const w = c.width || Math.max(...c.map.map((r) => r.length));
    const h = c.map.length;
    const board = Array.from({ length: w * h }, (_, i) => c.map[Math.floor(i / w)]?.[i % w] || ' ');
    const floor = new Set(board.flatMap((t, i) => (t !== '#' && t !== ' ' ? [i] : [])));
    const start = c.start || ['A', 'B'].map((t) => board.indexOf(t));
    const goals = c.goals || ['G', 'F'].map((t) => board.indexOf(t));
    const objects = c.objects || [];
    const initial = { p: [...start], o: objects.map((o) => o.at), wait: [false, false] };
    if (c.objectPortals) initial.objectWait = objects.map(() => false);
    const xy = (t) => [t % w, Math.floor(t / w)];
    const pos = (x, y) => (x >= 0 && y >= 0 && x < w && y < h ? y * w + x : -1);
    const edge = (a, b) =>
      (c.grates || []).some(([x, y]) => (x === a && y === b) || (x === b && y === a));
    const occupied = (s, t) => s.p.includes(t) || s.o.includes(t);
    const flags = (s) =>
      Object.fromEntries([
        ...(c.buttons || []).map((b) => [b.id, occupied(s, b.at)]),
        ...(c.beholder ? [[c.beholder.id, c.beholder.tiles.some((t) => occupied(s, t))]] : []),
      ]);
    const height = (s, t) =>
      c.lift?.at === t ? (flags(s)[c.lift.id] ? 1 : 0) : (c.heights || []).includes(t) ? 1 : 0;
    const spike = (s, t) =>
      (c.spikes || []).some((v) => v.at === t && (v.on ? !!flags(s)[v.id] : !flags(s)[v.id]));
    const portal = (t) => (c.portals || []).find((g) => g.cycle.includes(t));
    function resolve(s) {
      // A waiting player may cancel by walking off the entrance.
      let changed = true;
      while (changed) {
        changed = false;
        for (let i = 0; i < objects.length; i++)
          if (s.o[i] === null && !occupied(s, objects[i].at)) {
            s.o[i] = objects[i].at;
            changed = true;
          }
        // Optional crate portal support, used by imported Portal Lock only.
        if (c.objectPortals) {
          for (let i = 0; i < objects.length; i++) {
            if (!s.objectWait[i]) continue;
            const g = portal(s.o[i]);
            if (!g) {
              s.objectWait[i] = false;
              continue;
            }
            const target = g.cycle[(g.cycle.indexOf(s.o[i]) + 1) % g.cycle.length];
            if (!occupied(s, target)) {
              s.o[i] = target;
              s.objectWait[i] = false;
              changed = true;
            }
          }
        }
        for (let i = 0; i < 2; i++)
          if (s.wait[i]) {
            const g = portal(s.p[i]);
            if (!g) {
              s.wait[i] = false;
              continue;
            }
            const target = g.cycle[(g.cycle.indexOf(s.p[i]) + 1) % g.cycle.length];
            if (!occupied(s, target)) {
              s.p[i] = target;
              s.wait[i] = false;
              changed = true;
            }
          }
      }
    }
    function rays(s) {
      const [a, b] = s.p;
      if (c.crystals === 'crossed') {
        return [
          {
            color: 0,
            tiles: Array.from({ length: Math.floor(a / w) + 1 }, (_, y) => y * w + (a % w)),
          },
          {
            color: 1,
            tiles: Array.from({ length: (b % w) + 1 }, (_, x) => Math.floor(b / w) * w + x),
          },
        ];
      }
      if (c.crystals === 'personal') {
        return [
          {
            color: 0,
            tiles: Array.from({ length: Math.floor(a / w) + 1 }, (_, y) => y * w + (a % w)),
          },
        ];
      }
      return (c.rays || []).map((ray) => {
        const tiles = [];
        for (const t of ray.tiles) {
          tiles.push(t);
          if (s.p[ray.color] === t) break;
        }
        return { ...ray, tiles };
      });
    }
    const unsafe = (s) =>
      s.p.some((t) => spike(s, t)) || rays(s).some((r) => r.tiles.includes(s.p[1 - r.color]));
    const win = (s) => s.p[0] === goals[0] && s.p[1] === goals[1];
    const pit = (x, y, t) => (c.pits || []).includes(x + ',' + y) || (c.pitAll && !floor.has(t));
    function move(s, i, dx, dy) {
      if (c.switchOnly) return { error: 'Mechanism demonstration only.' };
      const q = { p: [...s.p], o: [...s.o], wait: [...s.wait] };
      if (c.objectPortals) q.objectWait = [...s.objectWait];
      const from = q.p[i],
        [x, y] = xy(from),
        nx = x + dx,
        ny = y + dy,
        t = pos(nx, ny);
      if (!floor.has(t))
        return { error: pit(nx, ny, t) ? 'Fall: unsafe move cancelled.' : 'No floor / wall.' };
      if (q.p[1 - i] === t || height(s, t) > height(s, from)) return { error: 'Blocked.' };
      const objectIndex = q.o.indexOf(t);
      if (objectIndex !== -1) {
        const obj = objects[objectIndex],
          roll = obj.axis === (dx ? 'x' : 'y');
        if (height(s, from) !== height(s, t)) return { error: 'Cannot push from this height.' };
        let bx = nx,
          by = ny,
          bt = t,
          dest = t;
        do {
          bx += dx;
          by += dy;
          bt = pos(bx, by);
          if (
            edge(dest, bt) ||
            occupied(s, bt) ||
            (floor.has(bt) && height(s, bt) !== height(s, t))
          )
            break;
          if (!floor.has(bt)) {
            if (pit(bx, by, bt)) dest = null;
            break;
          }
          dest = bt;
          if (!roll) break;
        } while (true);
        if (dest === t) return { error: 'Object cannot be pushed.' };
        q.o[objectIndex] = dest;
        if (c.objectPortals) q.objectWait[objectIndex] = !!portal(dest);
      }
      q.p[i] = t;
      q.wait[i] = !!portal(t);
      resolve(q);
      if (unsafe(q)) return { error: 'Danger: lethal move cancelled.' };
      return { state: q };
    }
    function solve(limit = 150000) {
      const key = (s) => JSON.stringify(s);
      const first = key(initial),
        queue = [initial],
        seen = new Map([[first, null]]),
        reverse = new Map(),
        winners = [];
      for (let i = 0; i < queue.length; i++) {
        const s = queue[i],
          from = key(s);
        if (win(s)) winners.push(from);
        for (let p = 0; p < 2; p++)
          for (const [dx, dy, label] of directions) {
            const r = move(s, p, dx, dy);
            if (!r.state) continue;
            const to = key(r.state);
            if (!reverse.has(to)) reverse.set(to, []);
            reverse.get(to).push(from);
            if (!seen.has(to)) {
              if (queue.length >= limit) return { states: queue.length, truncated: true };
              seen.set(to, { from, action: (p ? 'B' : 'A') + label });
              queue.push(r.state);
            }
          }
      }
      let solution = null;
      if (winners.length) {
        solution = [];
        for (let k = winners[0]; k !== first;) {
          const parent = seen.get(k);
          solution.push(parent.action);
          k = parent.from;
        }
        solution.reverse();
      }
      const reachable = new Set(winners),
        back = [...winners];
      for (let i = 0; i < back.length; i++)
        for (const p of reverse.get(back[i]) || [])
          if (!reachable.has(p)) {
            reachable.add(p);
            back.push(p);
          }
      return {
        states: queue.length,
        minMoves: solution?.length ?? null,
        softlocks: queue.length - reachable.size,
        solution,
      };
    }
    return {
      width: w,
      heightCount: h,
      board,
      floor,
      initial,
      goals,
      objects,
      xy,
      flags,
      height,
      spike,
      rays,
      move,
      win,
      solve,
      directions,
    };
  }
  root.JellyDemo = { model };
})(typeof module === 'object' ? module.exports : window);
