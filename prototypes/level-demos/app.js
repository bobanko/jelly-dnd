(function () {
  'use strict';
  const config = JSON.parse(document.getElementById('demo-data').textContent);
  const model = JellyDemo.model(config);
  const $ = (id) => document.getElementById(id);
  const board = $('board');
  const colors = ['#6ee7a0', '#74b9ff'];
  let state = model.initial,
    active = 0,
    history = [],
    pressed = false;
  const center = (tile) => {
    const [x, y] = model.xy(tile);
    return [44 + x * 54, 44 + y * 54];
  };
  function svg(name, attrs = {}, content = '') {
    const n = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (content) n.textContent = content;
    board.append(n);
    return n;
  }
  function rect(x, y, w, h, fill, stroke = 'none', rx = 5) {
    return svg('rect', { x, y, width: w, height: h, fill, stroke, rx, 'stroke-width': 1.5 });
  }
  function text(x, y, value, fill = '#eaf0fa', size = 13) {
    return svg(
      'text',
      {
        x,
        y,
        fill,
        'font-size': size,
        'text-anchor': 'middle',
        'dominant-baseline': 'middle',
        'font-weight': 650,
      },
      value,
    );
  }
  function line(a, b, color, width = 2, dash = '') {
    return svg('line', {
      x1: a[0],
      y1: a[1],
      x2: b[0],
      y2: b[1],
      stroke: color,
      'stroke-width': width,
      'stroke-dasharray': dash,
      'stroke-linecap': 'round',
    });
  }
  function render() {
    const s =
      config.switchOnly && pressed ? { ...state, p: [config.buttons[0].at, state.p[1]] } : state;
    const f = model.flags(s);
    board.replaceChildren();
    board.setAttribute(
      'viewBox',
      '0 0 ' + (model.width * 54 + 34) + ' ' + (model.heightCount * 54 + 34),
    );
    for (const t of model.floor) {
      const [x, y] = center(t);
      const raised = model.height(s, t);
      rect(x - 25, y - 25, 50, 50, raised ? '#727d94' : '#394657', '#536174', 4);
      if (config.lift || config.heights) text(x - 17, y - 17, raised ? '1' : '0', '#e0e6ee', 9);
    }
    // Mark edges at which the archived model allows an object to fall and respawn.
    for (const t of model.floor) {
      const [col, row] = model.xy(t);
      const [x, y] = center(t);
      for (const [dx, dy] of model.directions) {
        const xx = col + dx,
          yy = row + dy;
        const inside = xx >= 0 && yy >= 0 && xx < model.width && yy < model.heightCount;
        const empty = !inside || !model.floor.has(yy * model.width + xx);
        if (empty && (config.pitAll || (config.pits || []).includes(xx + ',' + yy))) {
          const edgeX = x + dx * 25,
            edgeY = y + dy * 25;
          line(
            [edgeX - dy * 20, edgeY - dx * 20],
            [edgeX + dy * 20, edgeY + dx * 20],
            '#ee8a85',
            2,
            '4 4',
          );
        }
      }
    }
    if (config.crystals) {
      line([44, 10], [44 + (model.width - 1) * 54, 10], colors[0], 1.5, '4 4');
      if (config.crystals === 'crossed')
        line([10, 44], [10, 44 + (model.heightCount - 1) * 54], colors[1], 1.5, '4 4');
    }
    for (const b of config.buttons || []) {
      const [x, y] = center(b.at);
      for (const t of [
        ...(config.spikes || []).filter((t) => t.id === b.id).map((t) => t.at),
        ...(config.lift?.id === b.id ? [config.lift.at] : []),
      ])
        line([x, y], center(t), '#e9b85c', 1.5, '4 4');
      rect(x - 18, y - 18, 36, 36, f[b.id] ? '#e7b64e' : '#796136', '#f4cc79');
      text(x, y, b.id, f[b.id] ? '#20252f' : '#fff');
    }
    if (config.beholder) {
      const tiles = config.beholder.tiles;
      const a = center(tiles[0]),
        b = center(tiles[tiles.length - 1]);
      line([a[0], 17], b, f[config.beholder.id] ? '#d8a0ff' : '#9d7bb7', 3, '6 4');
      text(a[0], 12, '◇', '#d8a0ff', 18);
      for (const trap of config.spikes || [])
        line(center(tiles[0]), center(trap.at), '#c19ade', 1.3, '3 5');
    }
    if (config.lift) {
      const t = config.lift.at,
        [x, y] = center(t),
        up = model.height(s, t);
      rect(x - 23, y - 23, 46, 46, up ? '#727d94' : '#394657', '#e9b85c');
      text(x, y, up ? '↑' : '↓', '#f8cf7c', 22);
    }
    for (const t of config.spikes || []) {
      const [x, y] = center(t.at),
        on = model.spike(s, t.at);
      rect(x - 23, y - 23, 46, 46, on ? '#80373f' : '#343d49', on ? '#ed8587' : '#6c7888');
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
          const xx = x + i * 12,
            yy = y + j * 12;
          if (on)
            svg('path', {
              d:
                'M' +
                (xx - 4) +
                ' ' +
                (yy + 4) +
                ' L' +
                xx +
                ' ' +
                (yy - 5) +
                ' L' +
                (xx + 4) +
                ' ' +
                (yy + 4) +
                ' Z',
              fill: '#f8a4a6',
            });
          else svg('circle', { cx: xx, cy: yy, r: 2.5, fill: '#171c24' });
        }
    }
    for (const group of config.portals || [])
      group.cycle.forEach((t, i) => {
        const [x, y] = center(t);
        svg('ellipse', {
          cx: x,
          cy: y,
          rx: 20,
          ry: 15,
          fill: '#252033',
          stroke: group.color,
          'stroke-width': 3,
        });
        text(x, y, String(i + 1), group.color, 16);
      });
    for (const [a, b] of config.grates || []) {
      const p = center(a),
        q = center(b),
        x = (p[0] + q[0]) / 2,
        y = (p[1] + q[1]) / 2;
      const horizontal = p[0] === q[0];
      line(
        [x - (horizontal ? 23 : 0), y - (horizontal ? 0 : 23)],
        [x + (horizontal ? 23 : 0), y + (horizontal ? 0 : 23)],
        '#c6d4df',
        5,
        '3 4',
      );
    }
    model.goals.forEach((t, i) => {
      const [x, y] = center(t);
      rect(x - 18, y - 18, 36, 36, 'none', colors[i], 7);
      text(x, y, '◇', colors[i], 21);
    });
    for (const ray of model.rays(s)) {
      const tiles = ray.tiles;
      if (!tiles.length) continue;
      const [x, y] = center(tiles[0]),
        end = center(tiles[tiles.length - 1]);
      let from;
      if (config.crystals === 'crossed') from = ray.color === 0 ? [x, 10] : [10, y];
      else if (config.crystals === 'personal') from = [x, 10];
      else {
        const [u, v] = center((config.rays || []).find((r) => r.color === ray.color).tiles[1]);
        from = [x + (x - u) * 0.57, y + (y - v) * 0.57];
      }
      line(from, end, colors[ray.color], 8);
      line(from, end, '#e9ffff', 2);
      text(from[0], from[1], '◆', colors[ray.color], 17);
    }
    s.o.forEach((t, i) => {
      if (t === null) return;
      const [x, y] = center(t),
        o = model.objects[i];
      rect(
        x - 18,
        y - 18,
        36,
        36,
        '#ba8a52',
        s.objectWait?.[i] ? '#ffdf69' : '#efcd9b',
        o.kind === 'barrel' ? 10 : 3,
      );
      text(x, y, o.kind === 'barrel' ? (o.axis === 'x' ? '↔' : '↕') : '×', '#583b25', 22);
    });
    s.p.forEach((t, i) => {
      const [x, y] = center(t);
      if (active === i && !config.switchOnly)
        svg('circle', {
          cx: x,
          cy: y,
          r: 23,
          fill: 'none',
          stroke: 'white',
          'stroke-dasharray': '4 3',
          'stroke-width': 2,
        });
      rect(x - 16, y - 16, 32, 32, colors[i], s.wait[i] ? '#f3cc65' : '#e2f0f6', 11);
      text(x, y, (i ? 'B' : 'A') + (s.wait[i] ? '…' : ''), '#152029', 15);
    });
    $('moves').textContent = 'Moves: ' + history.length;
    $('a').setAttribute('aria-pressed', String(active === 0));
    $('b').setAttribute('aria-pressed', String(active === 1));
    $('undo').disabled = !history.length;
    if (!config.switchOnly && model.win(state))
      $('message').textContent = 'Both finish runes reached!';
    const pending = s.o.flatMap((t, i) =>
      t === null
        ? ['Object ' + (i + 1) + ' waiting to respawn']
        : s.objectWait?.[i]
          ? ['Object ' + (i + 1) + ' waiting at portal']
          : [],
    );
    $('pending').textContent = pending.join(' • ');
    $('toggle').textContent = pressed ? 'Release P' : 'Press P';
    $('toggle').setAttribute('aria-pressed', String(pressed));
  }
  function go(player, dx, dy) {
    if (config.switchOnly || model.win(state)) return;
    const result = model.move(state, player, dx, dy);
    if (result.state) {
      history.push(state);
      state = result.state;
      $('message').textContent = '';
    } else $('message').textContent = result.error;
    active = player;
    render();
  }
  $('a').onclick = () => {
    active = 0;
    render();
  };
  $('b').onclick = () => {
    active = 1;
    render();
  };
  for (const button of document.querySelectorAll('[data-dir]')) {
    const [dx, dy] = button.dataset.dir.split(',').map(Number);
    button.onclick = () => go(active, dx, dy);
  }
  $('reset').onclick = () => {
    state = model.initial;
    history = [];
    pressed = false;
    active = 0;
    $('message').textContent = '';
    render();
  };
  $('undo').onclick = () => {
    if (history.length) state = history.pop();
    $('message').textContent = '';
    render();
  };
  $('toggle').onclick = () => {
    pressed = !pressed;
    render();
  };
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || config.switchOnly) return;
    const keys = {
      w: [0, 0, -1],
      a: [0, -1, 0],
      s: [0, 0, 1],
      d: [0, 1, 0],
      ArrowUp: [1, 0, -1],
      ArrowLeft: [1, -1, 0],
      ArrowDown: [1, 0, 1],
      ArrowRight: [1, 1, 0],
    };
    if (keys[e.key]) {
      e.preventDefault();
      go(...keys[e.key]);
    }
  });
  $('title').textContent = config.title;
  $('status').textContent = config.status;
  $('play-controls').hidden = !!config.switchOnly;
  $('toggle').hidden = !config.switchOnly;
  $('solution').textContent =
    config.result?.solution?.join(' ') || 'No verified solution for this sketch.';
  $('stats').textContent = config.switchOnly
    ? 'Switch-state illustration; not playable.'
    : config.result?.minMoves === null
      ? 'No solution in this model.'
      : config.result.minMoves +
        ' moves minimum · ' +
        config.result.states +
        ' reachable states · ' +
        config.result.softlocks +
        ' softlocks';
  if (config.dark) document.body.classList.add('dark');
  render();
})();
