// Draws the Lifestack chart from data/skills.yaml. No libraries needed.
(function () {
  var root = document.getElementById('lifestack');
  var data = JSON.parse(document.getElementById('lifestack-data').textContent);
  var plot = root.querySelector('.ls-plot');
  var detail = root.querySelector('.ls-detail');
  var range = root.querySelector('.ls-range');
  var play = root.querySelector('.ls-play');
  var careerToggle = root.querySelector('.ls-career-toggle');
  var stepToggle = root.querySelector('.ls-step-toggle');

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

  var years = data.skills.filter(function (s) { return !s.planned; }).map(function (s) { return s.year; })
    .concat(data.career.map(function (c) { return c.to || c.from; }));
  var now = Math.max.apply(null, years);
  data.directions.concat(data.stepChanges).forEach(function (d) { d.serves = d.skills.map(function (id) { return byId[id]; }).filter(Boolean); });
  data.career.forEach(function (c) { c.end = c.to || now; });
  var first = Math.min.apply(null, years);
  var last = now;
  var axisEnd = Math.max.apply(null, data.skills.map(function (s) { return s.year; }).concat(now));
  var shownYear = last, picked = null, timer = null, view = null, directionEls = [];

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

  var levels = { good: 'Developed', ok: 'Developing', interested: 'Undeveloped' };

  // Full, half and empty circles for the three levels.
  function drawMark(parent, x, y, kind, colour) {
    if (kind === 'step') {
      var star = '';
      for (var i = 0; i < 10; i++) {
        var size = i % 2 ? 3.4 : 8, turn = Math.PI * (i / 5 - 0.5);
        star += (i ? 'L' : 'M') + (x + size * Math.cos(turn)).toFixed(1) + ',' + (y + size * Math.sin(turn)).toFixed(1);
      }
      svg('path', { d: star + 'z', 'class': 'ls-star' }, parent);
      return;
    }
    if (kind === 'milestone') {
      svg('rect', { x: x - 5, y: y - 5, width: 10, height: 10, transform: 'rotate(45 ' + x + ' ' + y + ')', fill: colour, stroke: '#fff', 'stroke-width': 2 }, parent);
      return;
    }
    svg('circle', { cx: x, cy: y, r: 8, fill: '#fff' }, parent);
    var ring = svg('circle', { cx: x, cy: y, r: 5, fill: kind === 'good' ? colour : '#fff', stroke: colour, 'stroke-width': 2 }, parent);
    if (kind === 'planned') ring.setAttribute('stroke-dasharray', '2.2 1.7');
    if (kind === 'ok') svg('path', { d: 'M' + x + ',' + (y - 5) + 'a5,5 0 0 0 0,10z', fill: colour }, parent);
  }

  function draw() {
    var width = plot.clientWidth;
    if (!width) return;
    plot.textContent = '';
    var left = 24, right = width - 14;
    var rowHeight = width < 600 ? 24 : 20; // room for a fingertip on phones
    function x(year) { return left + (year - first) / (axisEnd - first) * (right - left); }

    // The years stay in view while the chart scrolls.
    var axis = svg('svg', { 'class': 'ls-axis', viewBox: '0 0 ' + width + ' 24', height: 24, 'aria-hidden': 'true' }, plot);
    var chart = svg('svg', { role: 'group', 'aria-label': 'What led to what, ' + first + ' to ' + last }, plot);
    var font = getComputedStyle(plot).fontFamily;
    var ctx = document.createElement('canvas').getContext('2d');
    ctx.font = 'bold 12px ' + font;

    // Space an item and its label take up, with the label on the right or left.
    function extent(s, flip) {
      var w = ctx.measureText(s.name).width + 14, end = s.x2 || s.x;
      return flip ? [s.x - w, end + 8] : [s.x - 8, end + w];
    }
    function fits(row, box) {
      return box[0] >= 0 && box[1] <= width && !(row || []).some(function (r) { return box[0] < r[1] && box[1] > r[0]; });
    }
    // Give each item the first row where its label does not touch another.
    function pack(items, rows, top) {
      items.forEach(function (s) {
        s.flip = extent(s, false)[1] > width;
        var box = extent(s, s.flip), row = 0;
        while (rows[row] && !fits(rows[row], box)) row++;
        (rows[row] = rows[row] || []).push(box);
        s.y = top + row * rowHeight;
      });
    }

    var gridTop = 0, y = 0;
    var steps = stepToggle.checked ? data.stepChanges : [];
    var career = careerToggle.checked ? data.career : [];
    career.forEach(function (c) {
      c.x = x(c.from);
      c.x2 = Math.max(c.x + 8, x(c.end));
    });
    // A step change sits beside the heading of a field it opened up, or in that
    // field's rows if there is no space. Latest first, as those have less room.
    var headings = {}, inRows = [];
    data.domains.forEach(function (d) { headings[d.id] = [[0, ctx.measureText(d.name).width * 13 / 12 + 24]]; });
    steps.slice().reverse().forEach(function (t) {
      t.x = x(t.year);
      t.lane = null;
      t.serves.some(function (s) {
        return [false, true].some(function (flip) {
          var box = extent(t, flip);
          if (!fits(headings[s.domain], box)) return false;
          headings[s.domain].push(box);
          t.flip = flip;
          t.lane = s.domain;
          return true;
        });
      });
      if (!t.lane) { t.domain = t.serves[0].domain; inRows.push(t); }
    });
    var lanes = data.domains.map(function (d) {
      var top = y, rows = [];
      function here(s) { return s.domain === d.id; }
      var skills = data.skills.filter(here);
      skills.forEach(function (s) { s.x = x(s.year); });
      pack(skills, rows, top + 38);
      pack(inRows.filter(here), rows, top + 38);
      // Education and jobs fill the gaps left in the field they belong to.
      pack(career.filter(here), rows, top + 38);
      steps.forEach(function (t) { if (t.lane === d.id) t.y = top + 14; });
      y = top + 40 + rows.length * rowHeight;
      return { domain: d, top: top };
    });
    var height = y + 22;
    chart.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    chart.setAttribute('height', height);

    if (axisEnd > now) {
      var nextX = x(now + 0.5);
      svg('rect', { x: nextX, y: gridTop, width: width - nextX, height: height - 20 - gridTop, 'class': 'ls-next' }, chart);
      svg('text', { x: width, y: 14, 'text-anchor': 'end', 'class': 'ls-heading' }, axis).textContent = 'Next';
    }
    var bands = svg('g', {}, chart);

    // Year grid
    var step = width < 600 ? 10 : 5;
    for (var yr = Math.ceil(first / step) * step; yr <= last; yr += step) {
      svg('line', { x1: x(yr), x2: x(yr), y1: gridTop, y2: height - 20, 'class': 'ls-grid' }, chart);
      svg('text', { x: x(yr), y: 14, 'text-anchor': 'middle', 'class': 'ls-muted' }, axis).textContent = yr;
      svg('text', { x: x(yr), y: height - 4, 'text-anchor': 'middle', 'class': 'ls-muted' }, chart).textContent = yr;
    }

    // Lanes, links, then skills on top
    lanes.forEach(function (lane) {
      svg('line', { x1: 0, x2: width, y1: lane.top, y2: lane.top, 'class': 'ls-grid' }, chart);
      svg('rect', { x: 0, y: lane.top + 9, width: 10, height: 10, rx: 2, fill: lane.domain.color }, chart);
      svg('text', { x: 16, y: lane.top + 18, 'class': 'ls-heading' }, chart).textContent = lane.domain.name;
    });
    var map = svg('g', {}, chart);
    // Keeps lines from running through a name.
    function backing(g, bx, by, w, flip) {
      svg('rect', { x: bx + (flip ? 5 : 0), y: by - 8, width: w - 5, height: 16, 'class': 'ls-back' }, g);
    }
    var stepLines = steps.map(function (t) {
      return svg('line', { x1: t.x, x2: t.x, y1: gridTop, y2: height - 20, 'class': 'ls-step-line' }, map);
    });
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
      svg('rect', { x: s.flip ? s.x - w : s.x - 9, y: s.y - rowHeight / 2, width: w + 9, height: rowHeight, rx: 3, fill: 'transparent', 'class': 'ls-hit' }, g);
      backing(g, s.flip ? s.x - w : s.x, s.y, w, s.flip);
      drawMark(g, s.x, s.y, s.planned ? 'planned' : s.type === 'milestone' ? 'milestone' : s.level, domains[s.domain].color);
      svg('text', { x: s.flip ? s.x - 10 : s.x + 10, y: s.y + 4, 'text-anchor': s.flip ? 'end' : 'start' }, g).textContent = s.name;
      interactive(g, s);
      return g;
    });

    var stepEls = steps.map(function (t) {
      var g = svg('g', { 'class': 'ls-node', role: 'button', tabindex: 0, 'aria-label': 'Step change: ' + t.name + ', ' + t.year }, map);
      var w = ctx.measureText(t.name).width + 12;
      svg('rect', { x: t.flip ? t.x - w : t.x - 9, y: t.y - rowHeight / 2, width: w + 9, height: rowHeight, rx: 3, fill: 'transparent', 'class': 'ls-hit' }, g);
      backing(g, t.flip ? t.x - w : t.x, t.y, w, t.flip);
      drawMark(g, t.x, t.y, 'step');
      svg('text', { x: t.flip ? t.x - 10 : t.x + 10, y: t.y + 4, 'text-anchor': t.flip ? 'end' : 'start' }, g).textContent = t.name;
      interactive(g, t);
      return g;
    });

    var careerEls = career.map(function (c) {
      var g = svg('g', { 'class': 'ls-node', role: 'button', tabindex: 0, 'aria-label': c.name + ', ' + period(c) }, map);
      var w = ctx.measureText(c.name).width + 12;
      svg('rect', { x: c.flip ? c.x - w : c.x - 4, y: c.y - rowHeight / 2, width: c.x2 - c.x + w + 4, height: rowHeight, rx: 3, fill: 'transparent', 'class': 'ls-hit' }, g);
      backing(g, c.flip ? c.x - w : c.x2, c.y, w, c.flip);
      svg('rect', {
        x: c.x, y: c.y - 4, width: c.x2 - c.x, height: 8, rx: 4,
        'class': 'ls-span' + (c.kind === 'study' ? ' is-study' : '')
      }, g);
      svg('text', { x: c.flip ? c.x - 6 : c.x2 + 6, y: c.y + 4, 'text-anchor': c.flip ? 'end' : 'start' }, g).textContent = c.name;
      interactive(g, c);
      return g;
    });

    view = { map: map, nodes: nodeEls, links: linkEls, career: careerEls, stepEls: stepEls, stepLines: stepLines, bands: bands, steps: steps, jobs: career, top: gridTop, height: height };
    showYear(shownYear);
    trace(picked);
  }

  function period(c) {
    if (!c.to) return c.from + ' to now';
    return c.from === c.to ? String(c.from) : c.from + ' to ' + c.to;
  }

  function interactive(el, item) {
    function toggle() { pick(picked === item ? null : item); }
    el.addEventListener('mouseenter', function () { if (!picked) trace(item); });
    el.addEventListener('mouseleave', function () { if (!picked) trace(null); });
    el.addEventListener('click', toggle);
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
    });
  }

  function startedDuring(c) {
    return data.skills.filter(function (s) { return s.year >= c.from && s.year <= c.end; });
  }

  // Highlight a skill's whole chain, or everything begun during a job or degree.
  function trace(item) {
    var skill = item && item.kind ? null : item;
    var direction = item && item.kind === 'direction' ? item : null;
    var stepChange = item && item.kind === 'step' ? item : null;
    var career = item && item.kind && !direction && !stepChange ? item : null;
    var on = new Set(), back = new Set(), forward = new Set();
    if (skill) {
      back = reach(skill, 'sources');
      forward = reach(skill, 'targets');
      on = new Set([skill].concat(Array.from(back), Array.from(forward)));
    }
    if (direction) {
      // Everything that serves the direction, and all the roots of those skills.
      direction.serves.forEach(function (s) { on.add(s); reach(s, 'sources', back); });
      back.forEach(function (s) { on.add(s); });
    }
    if (stepChange) {
      // The skills it opened up, and everything they led to.
      stepChange.serves.forEach(function (s) { on.add(s); reach(s, 'targets', forward); });
      forward.forEach(function (s) { on.add(s); });
    }
    view.stepEls.forEach(function (el, i) {
      var chosen = view.steps[i] === stepChange;
      el.classList.toggle('is-on', chosen);
      el.classList.toggle('is-picked', chosen);
      el.setAttribute('aria-pressed', view.steps[i] === picked);
      view.stepLines[i].classList.toggle('is-on', chosen);
    });
    directionEls.forEach(function (el, i) { el.setAttribute('aria-pressed', data.directions[i] === picked); });
    view.bands.textContent = '';
    if (career) {
      on = new Set(startedDuring(career));
      var pad = 10;
      svg('rect', {
        x: career.x - pad, y: view.top, width: career.x2 - career.x + pad * 2, height: view.height - 20 - view.top, 'class': 'ls-band'
      }, view.bands);
    }
    view.career.forEach(function (el, i) {
      var chosen = view.jobs[i] === career;
      el.classList.toggle('is-on', chosen);
      el.classList.toggle('is-picked', chosen);
      el.setAttribute('aria-pressed', view.jobs[i] === picked);
    });
    view.map.classList.toggle('is-tracing', !!item);
    view.nodes.forEach(function (el, i) {
      el.classList.toggle('is-on', on.has(data.skills[i]));
      el.classList.toggle('is-picked', data.skills[i] === skill || !!(direction || stepChange) && (direction || stepChange).serves.indexOf(data.skills[i]) >= 0);
      el.setAttribute('aria-pressed', data.skills[i] === picked);
    });
    view.links.forEach(function (el, i) {
      var a = links[i].source, b = links[i].target;
      el.classList.toggle('is-on', direction || stepChange ? on.has(a) && on.has(b) :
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
    if (skill && (skill.year || skill.from) > shownYear) showYear(last);
    trace(skill);
    detail.textContent = '';
    detail.classList.toggle('is-open', !!skill);
    if (!skill) {
      // A crossroads has many skills both behind it and ahead of it.
      var hubs = data.skills.map(function (s) { return [reach(s, 'sources').size * reach(s, 'targets').size, s]; })
        .sort(function (a, b) { return b[0] - a[0]; }).slice(0, 3);
      list('Where the most paths cross:', hubs.map(function (h) { return h[1]; }));
      var note = careerToggle.checked ? 'Choose a job or degree to see what began in those years.' : 'Choose any mark to trace its path.';
      html('p', note, detail, 'ls-note');
      return;
    }
    html('button', 'Clear', detail, 'ls-clear').addEventListener('click', function () { pick(null); });
    var title = html('p', '', detail);
    html('strong', skill.name, title);
    if (skill.kind !== 'direction') title.appendChild(document.createTextNode(', ' + (skill.from && skill.kind ? period(skill) : skill.planned ? 'planned from ' + skill.year : skill.year) + (skill.check ? ' (dates to be confirmed)' : '')));
    if (skill.note) html('p', skill.note, detail);
    if (skill.kind === 'direction') {
      list('Skills that serve it' + (skill.check ? ' (draft)' : '') + ':', skill.serves);
      if (skill.project) html('a', skill.project, html('p', 'Project: ', detail)).href = skill.projectUrl;
    } else if (skill.kind === 'step') {
      html('p', skill.why, detail);
      list('What it opened up' + (skill.draft ? ' (draft)' : '') + ':', skill.serves);
      return;
    } else if (skill.kind) {
      list('Began in these years:', startedDuring(skill));
      return;
    }
    if (!skill.kind) {
      if (skill.level && !skill.planned) html('p', levels[skill.level] + (data.levelsDraft ? ' (draft rating)' : ''), detail);
      list('Led on from:', skill.sources, function (s) { return isDraft(s, skill); });
      list('Led to:', skill.targets, function (s) { return isDraft(skill, s); });
    }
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
    view.nodes.forEach(function (el, i) { el.classList.toggle('ls-later', data.skills[i].planned ? year < last : data.skills[i].year > year); });
    view.steps.forEach(function (t, i) {
      view.stepEls[i].classList.toggle('ls-later', t.year > year);
      view.stepLines[i].classList.toggle('ls-later', t.year > year);
    });
    view.career.forEach(function (el, i) { el.classList.toggle('ls-later', view.jobs[i].from > year); });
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
    if (picked && (picked.year || picked.from) > +range.value) pick(null);
    showYear(+range.value);
  });

  var directionBar = root.querySelector('.ls-directions');
  directionEls = data.directions.map(function (d) {
    var el = html('button', d.name, directionBar);
    el.type = 'button';
    el.addEventListener('click', function () { pick(picked === d ? null : d); });
    return el;
  });
  directionBar.hidden = !directionEls.length;

  var legend = root.querySelector('.ls-legend');
  function legendItem(kind, text) {
    var li = html('li', '', legend);
    drawMark(svg('svg', { width: 16, height: 16, 'aria-hidden': 'true' }, li), 8, 8, kind, '#5b6670');
    html('span', text, li);
  }
  function has(test) { return data.skills.some(test); }
  legendItem('good', levels.good);
  legendItem('ok', levels.ok);
  legendItem('interested', levels.interested);
  if (has(function (s) { return s.planned; })) legendItem('planned', 'Planned');
  legendItem('milestone', 'Milestone');
  if (data.stepChanges.length) legendItem('step', 'Step change');
  var drafts = [];
  if (data.levelsDraft) drafts.push('Ratings are drafts.');
  if (links.some(function (l) { return l.draft; })) drafts.push('Dashed lines are draft links.');
  if (drafts.length) html('li', drafts.join(' '), legend, 'ls-draft');
  legend.hidden = false;

  [careerToggle, stepToggle].forEach(function (toggle) {
    toggle.addEventListener('change', function () {
      picked = null;
      draw();
      pick(null);
    });
  });

  // Escape or a click on empty space clears the choice.
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && picked) pick(null); });
  plot.addEventListener('click', function (e) { if (picked && !e.target.closest('.ls-node')) pick(null); });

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
