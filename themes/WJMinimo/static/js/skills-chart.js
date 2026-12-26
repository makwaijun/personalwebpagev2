// Draws the skills chart from data/skills.yaml. No libraries needed.
(function () {
  var root = document.getElementById('lifestack');
  var data = JSON.parse(document.getElementById('lifestack-data').textContent);
  var plot = root.querySelector('.ls-plot');
  var detail = root.querySelector('.ls-detail');
  var range = root.querySelector('.ls-range');
  var play = root.querySelector('.ls-play');

  var byId = {}, domains = {}, links = [];
  data.domains.forEach(function (d) { domains[d.id] = d; });
  data.skills.sort(function (a, b) { return a.year - b.year; });
  data.skills.forEach(function (s) { byId[s.id] = s; s.sources = []; s.targets = []; });
  data.skills.forEach(function (s) {
    function add(draft) {
      return function (id) {
        var source = byId[id];
        if (!source) { console.warn('skills.yaml: unknown skill "' + id + '" in ' + s.id); return; }
        links.push({ source: source, target: s, draft: draft });
        s.sources.push(source);
        source.targets.push(s);
      };
    }
    s.from.forEach(add(false));
    s.maybe.forEach(add(true));
  });

  var first = data.skills[0].year;
  var last = data.skills[data.skills.length - 1].year;
  var shownYear = last, picked = null, timer = null, view = null;

  function svg(tag, attrs, parent) {
    var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (var k in attrs) el.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(el);
    return el;
  }
  function html(tag, text, parent, cls) {
    var el = document.createElement(tag);
    if (text) el.textContent = text;
    if (cls) el.className = cls;
    if (parent) parent.appendChild(el);
    return el;
  }

  // Everything reachable from a skill by following one direction of links.
  function reach(skill, dir, seen) {
    seen = seen || new Set();
    skill[dir].forEach(function (n) {
      if (!seen.has(n)) { seen.add(n); reach(n, dir, seen); }
    });
    return seen;
  }

  function countAt(year, domain) {
    return data.skills.filter(function (s) { return s.year <= year && s.domain === domain; }).length;
  }

  function draw() {
    var width = plot.clientWidth;
    if (!width) return;
    plot.textContent = '';
    var left = 24, right = width - 14;
    function x(year) { return left + (year - first) / (last - first) * (right - left); }

    var chart = svg('svg', { role: 'group', 'aria-label': 'Skills gathered from ' + first + ' to ' + last }, plot);
    var font = getComputedStyle(plot).fontFamily;
    var ctx = document.createElement('canvas').getContext('2d');
    ctx.font = 'bold 12px ' + font;

    // Lay out the map first: each lane packs its labels into as few rows as fit.
    var stackTop = 26, stackBottom = 176, y = stackBottom + 40;
    var lanes = data.domains.map(function (d) {
      var rows = [], top = y;
      data.skills.filter(function (s) { return s.domain === d.id; }).forEach(function (s) {
        var w = ctx.measureText(s.name).width + 14;
        s.x = x(s.year);
        s.flip = s.x + w > width;
        var from = s.flip ? s.x - w : s.x - 8, to = s.flip ? s.x + 8 : s.x + w;
        var row = 0;
        while (rows[row] && rows[row].some(function (r) { return from < r[1] && to > r[0]; })) row++;
        (rows[row] = rows[row] || []).push([from, to]);
        s.y = top + 38 + row * 20;
      });
      y = top + 38 + rows.length * 20 + 2;
      return { domain: d, top: top };
    });
    var height = y + 22;
    chart.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    chart.setAttribute('height', height);

    // Shared year grid
    var step = width < 600 ? 10 : 5;
    for (var yr = Math.ceil(first / step) * step; yr <= last; yr += step) {
      svg('line', { x1: x(yr), x2: x(yr), y1: stackTop, y2: height - 20, 'class': 'ls-grid' }, chart);
      [stackBottom + 16, height - 4].forEach(function (ty) {
        svg('text', { x: x(yr), y: ty, 'text-anchor': 'middle', 'class': 'ls-muted' }, chart).textContent = yr;
      });
    }

    // Stacked count
    var total = data.skills.length;
    function sy(n) { return stackBottom - n / total * (stackBottom - stackTop); }
    svg('text', { x: 0, y: 12, 'class': 'ls-heading' }, chart).textContent = 'Skills gathered so far';
    for (var n = 0; n <= total; n += 20) {
      svg('line', { x1: left, x2: right, y1: sy(n), y2: sy(n), 'class': 'ls-grid' }, chart);
      svg('text', { x: left - 6, y: sy(n) + 4, 'text-anchor': 'end', 'class': 'ls-muted' }, chart).textContent = n;
    }
    var clip = svg('rect', { x: 0, y: 0, width: width, height: stackBottom + 1 }, svg('clipPath', { id: 'ls-clip' }, chart));
    var stack = svg('g', { 'clip-path': 'url(#ls-clip)' }, chart);
    var years = [];
    for (yr = first; yr <= last; yr++) years.push(yr);
    var base = years.map(function () { return 0; });
    data.domains.slice().reverse().forEach(function (d) {
      var tops = years.map(function (v, i) { return base[i] + countAt(v, d.id); });
      var points = years.map(function (v, i) { return x(v) + ',' + sy(tops[i]); })
        .concat(years.map(function (v, i) { return x(v) + ',' + sy(base[i]); }).reverse());
      svg('polygon', { points: points.join(' '), fill: d.color, stroke: '#fff', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }, stack);
      base = tops;
    });

    // Lanes, links, then skills on top
    lanes.forEach(function (lane) {
      svg('line', { x1: 0, x2: width, y1: lane.top, y2: lane.top, 'class': 'ls-grid' }, chart);
      svg('rect', { x: 0, y: lane.top + 9, width: 10, height: 10, rx: 2, fill: lane.domain.color }, chart);
      svg('text', { x: 16, y: lane.top + 18, 'class': 'ls-heading' }, chart).textContent = lane.domain.name;
    });
    var map = svg('g', {}, chart);
    var linkEls = links.map(function (l) {
      var a = l.source, b = l.target;
      var bend = Math.max(24, (b.x - a.x) / 2);
      // Skills from the same year sit above each other, so bow the link out to the left.
      var c1 = a.year === b.year ? a.x - bend : a.x + bend;
      var c2 = b.x - bend;
      return svg('path', {
        d: 'M' + a.x + ',' + a.y + 'C' + c1 + ',' + a.y + ' ' + c2 + ',' + b.y + ' ' + b.x + ',' + b.y,
        'class': 'ls-link' + (l.draft ? ' is-draft' : '')
      }, map);
    });
    var nodeEls = data.skills.map(function (s) {
      var g = svg('g', { 'class': 'ls-node', role: 'button', tabindex: 0, 'aria-label': s.name + ', ' + s.year }, map);
      var w = ctx.measureText(s.name).width + 12;
      svg('rect', { x: s.flip ? s.x - w : s.x - 9, y: s.y - 10, width: w + 9, height: 20, rx: 3, fill: 'transparent', 'class': 'ls-hit' }, g);
      // A hollow mark means the year still needs confirming.
      var colour = domains[s.domain].color;
      var paint = s.check
        ? { fill: '#fff', stroke: colour, 'stroke-width': 2 }
        : { fill: colour, stroke: '#fff', 'stroke-width': 2 };
      var mark;
      if (s.type === 'milestone') {
        mark = svg('rect', { x: s.x - 5, y: s.y - 5, width: 10, height: 10, transform: 'rotate(45 ' + s.x + ' ' + s.y + ')' }, g);
      } else {
        mark = svg('circle', { cx: s.x, cy: s.y, r: s.check ? 5 : 6 }, g);
      }
      for (var k in paint) mark.setAttribute(k, paint[k]);
      svg('text', { x: s.flip ? s.x - 10 : s.x + 10, y: s.y + 4, 'text-anchor': s.flip ? 'end' : 'start' }, g).textContent = s.name;
      g.addEventListener('mouseenter', function () { if (!picked) trace(s); });
      g.addEventListener('mouseleave', function () { if (!picked) trace(null); });
      g.addEventListener('click', function () { pick(picked === s ? null : s); });
      g.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(picked === s ? null : s); }
        if (e.key === 'Escape') pick(null);
      });
      return g;
    });

    // Year readout on the stacked chart
    var cross = svg('line', { y1: stackTop, y2: stackBottom, 'class': 'ls-cross', visibility: 'hidden' }, chart);
    var tip = html('div', '', plot, 'ls-tip');
    tip.hidden = true;
    var hover = svg('rect', { x: 0, y: stackTop, width: width, height: stackBottom - stackTop, fill: 'transparent' }, chart);
    hover.addEventListener('pointermove', function (e) {
      var px = e.clientX - plot.getBoundingClientRect().left;
      var v = Math.round(first + (px - left) / (right - left) * (last - first));
      v = Math.max(first, Math.min(shownYear, v));
      cross.setAttribute('x1', x(v));
      cross.setAttribute('x2', x(v));
      cross.setAttribute('visibility', 'visible');
      tip.textContent = '';
      var sum = 0;
      var rows = data.domains.map(function (d) { var c = countAt(v, d.id); sum += c; return [c, d]; });
      html('strong', v + ': ' + sum + (sum === 1 ? ' skill' : ' skills'), tip);
      rows.forEach(function (r) {
        if (!r[0]) return;
        var line = html('div', '', tip);
        html('i', '', line).style.background = r[1].color;
        html('strong', String(r[0]), line);
        line.appendChild(document.createTextNode(' ' + r[1].name));
      });
      tip.hidden = false;
      var tx = x(v) + 12;
      if (tx + tip.offsetWidth > width) tx = Math.max(0, x(v) - 12 - tip.offsetWidth);
      tip.style.left = tx + 'px';
      tip.style.top = stackTop + 'px';
    });
    hover.addEventListener('pointerleave', function () {
      tip.hidden = true;
      cross.setAttribute('visibility', 'hidden');
    });

    view = { map: map, nodes: nodeEls, links: linkEls, clip: clip, x: x, width: width };
    showYear(shownYear);
    trace(picked);
  }

  function trace(skill) {
    var on = new Set(), back = new Set(), forward = new Set();
    if (skill) {
      back = reach(skill, 'sources');
      forward = reach(skill, 'targets');
      on = new Set([skill].concat(Array.from(back), Array.from(forward)));
    }
    view.map.classList.toggle('is-tracing', !!skill);
    view.nodes.forEach(function (el, i) {
      el.classList.toggle('is-on', on.has(data.skills[i]));
      el.classList.toggle('is-picked', data.skills[i] === skill);
      el.setAttribute('aria-pressed', data.skills[i] === picked);
    });
    view.links.forEach(function (el, i) {
      var a = links[i].source, b = links[i].target;
      el.classList.toggle('is-on',
        (back.has(a) && (back.has(b) || b === skill)) || (forward.has(b) && (forward.has(a) || a === skill)));
    });
  }

  function isDraft(source, target) {
    return links.some(function (l) { return l.draft && l.source === source && l.target === target; });
  }

  function list(label, skills, draft) {
    if (!skills.length) return;
    var p = html('p', label + ' ', detail);
    skills.forEach(function (s, i) {
      if (i) p.appendChild(document.createTextNode(', '));
      html('button', s.name, p).addEventListener('click', function () { pick(s); });
      if (draft && draft(s)) p.appendChild(document.createTextNode(' (draft)'));
    });
  }

  function pick(skill) {
    picked = skill;
    if (skill && skill.year > shownYear) showYear(last);
    trace(skill);
    detail.textContent = '';
    if (!skill) {
      // A crossroads has many skills both behind it and ahead of it.
      var hubs = data.skills.map(function (s) { return [reach(s, 'sources').size * reach(s, 'targets').size, s]; })
        .sort(function (a, b) { return b[0] - a[0]; }).slice(0, 3);
      list('Where the most paths cross:', hubs.map(function (h) { return h[1]; }));
      var note = '◆ marks a milestone.';
      if (data.skills.some(function (s) { return s.check; })) note += ' Hollow marks have a year still to be confirmed.';
      if (links.some(function (l) { return l.draft; })) note += ' Dashed lines are draft links, still to be confirmed.';
      html('p', note, detail, 'ls-note');
      return;
    }
    html('button', 'Clear', detail, 'ls-clear').addEventListener('click', function () { pick(null); });
    var title = html('p', '', detail);
    html('strong', skill.name, title);
    title.appendChild(document.createTextNode(', ' + skill.year + (skill.check ? ' (year to be confirmed)' : '')));
    list('Led on from:', skill.sources, function (s) { return isDraft(s, skill); });
    list('Led to:', skill.targets, function (s) { return isDraft(skill, s); });
    if (skill.posts.length) {
      var p = html('p', 'Read: ', detail);
      skill.posts.forEach(function (post, i) {
        if (i) p.appendChild(document.createTextNode(', '));
        html('a', post.title.trim(), p).href = post.url;
      });
    }
  }

  function showYear(year) {
    shownYear = year;
    range.value = year;
    root.querySelector('.ls-year').textContent = year;
    view.clip.setAttribute('width', year === last ? view.width : view.x(year));
    view.nodes.forEach(function (el, i) { el.classList.toggle('ls-later', data.skills[i].year > year); });
    view.links.forEach(function (el, i) { el.classList.toggle('ls-later', links[i].target.year > year); });
  }

  function stop() {
    clearInterval(timer);
    timer = null;
    play.textContent = 'Play';
  }

  play.addEventListener('click', function () {
    if (timer) { stop(); return; }
    pick(null);
    if (shownYear === last) showYear(first);
    play.textContent = 'Pause';
    timer = setInterval(function () {
      showYear(shownYear + 1);
      if (shownYear === last) stop();
    }, 350);
  });
  range.min = first;
  range.max = last;
  range.addEventListener('input', function () {
    stop();
    if (picked && picked.year > +range.value) pick(null);
    showYear(+range.value);
  });

  var body = document.querySelector('.ls-table tbody');
  data.skills.forEach(function (s) {
    var tr = html('tr', '', body);
    html('td', s.year + (s.check ? ' (to confirm)' : ''), tr);
    html('td', s.name, tr);
    html('td', domains[s.domain].name, tr);
    html('td', links.filter(function (l) { return l.target === s; }).map(function (l) {
      return l.source.name + (l.draft ? ' (draft)' : '');
    }).join(', '), tr);
  });

  root.querySelector('.ls-controls').hidden = false;
  detail.hidden = false;
  draw();
  pick(null);
  var drawnWidth = plot.clientWidth;
  new ResizeObserver(function () {
    if (plot.clientWidth === drawnWidth) return;
    drawnWidth = plot.clientWidth;
    draw();
  }).observe(plot);
})();
