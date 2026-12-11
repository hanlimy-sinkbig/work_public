/* ux-eval tracker: 시안 창(window) 하나에 붙어 조작을 측정한다. 외부 라이브러리 없음. */
(function (root) {
  'use strict';

  var SWITCH_SEL = '[role=tab],[data-tab],[data-rail-tab],[data-lview],[data-toggle]';

  function center(r) { return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function fitts(d, r) { var w = Math.max(1, Math.min(r.width, r.height)); return Math.log2(d / w + 1); }

  // 화면 영역: 좌 패널 / 중앙 / 우 패널 (시안의 #left, #right 기준, 없으면 3등분)
  function region(win, p) {
    var d = win.document, vw = win.innerWidth;
    var L = d.getElementById('left'), R = d.getElementById('right');
    var lr = L && L.getBoundingClientRect(), rr = R && R.getBoundingClientRect();
    var lx = lr && lr.width ? lr.right : vw / 3, rx = rr && rr.width ? rr.left : vw * 2 / 3;
    return p.x < lx ? 'L' : p.x >= rx ? 'R' : 'C';
  }

  // 화면 상태 서명: 바뀌면 "전환" 1회
  function stateSig(win) {
    var d = win.document, parts = [d.body.className];
    d.querySelectorAll('[aria-selected=true],[aria-expanded=true]').forEach(function (e) {
      parts.push(e.getAttribute('data-tab') || e.getAttribute('data-lview') || e.id || e.getAttribute('aria-label') || '');
    });
    d.querySelectorAll('.menu,[role=menu],[role=dialog],[id$=View],#left,#right').forEach(function (e) {
      var r = e.getBoundingClientRect();
      parts.push((e.id || e.className) + ':' + (e.hidden || !r.width ? 0 : Math.round(r.width / 50)));
    });
    return parts.join('|');
  }

  function parseRGB(s) {
    var m = (s || '').match(/[\d.]+/g); if (!m) return null;
    return { r: +m[0], g: +m[1], b: +m[2], a: m[3] === undefined ? 1 : +m[3] };
  }
  function lum(c) {
    function ch(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
  }
  function contrast(win, el) {
    var cs = win.getComputedStyle(el), fg = parseRGB(cs.color), e = el, bg = null;
    while (e && e.nodeType === 1) {
      var c = parseRGB(win.getComputedStyle(e).backgroundColor);
      if (c && c.a > 0.5) { bg = c; break; }
      e = e.parentElement;
    }
    if (!fg || !bg) return null;
    var a = lum(fg), b = lum(bg);
    return Math.round((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) * 10) / 10;
  }

  // 단계의 목표 요소 찾기: target(CSS) 중 보이는 것, contains(글자)가 있으면 그 글자가 든 것(자신 또는 가까운 줄), nth(1부터)번째
  function txt(e) { return e ? (e.innerText || e.value || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim() : ''; }
  function shown(e) { var r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }
  function hasText(e, t) {
    for (var k = 0, x = e; k < 2 && x; k++, x = x.parentElement) {   // 자신과 바로 위 줄까지만
      var v = txt(x);
      if (k > 0 && v.length > 160) break;
      if (v.indexOf(t) >= 0) return true;
    }
    return false;
  }
  function findEl(doc, s) {
    if (!s || !s.target) return null;
    var all = Array.prototype.slice.call(doc.querySelectorAll(s.target));
    if (s.contains) {   // 글자가 딱 맞는 것 > 자기 글자에 포함 > 가까운 줄에 포함 순
      var rank = function (e) { var t = txt(e), f = t.split(' ')[0] === s.contains || t === s.contains || (e.innerText || '').split('\n')[0].trim() === s.contains;
        return f ? 0 : t.indexOf(s.contains) >= 0 ? 1 : hasText(e, s.contains) ? 2 : 9; };
      all = all.map(function (e) { return [rank(e), e]; }).filter(function (x) { return x[0] < 9; })
        .sort(function (a, b) { return a[0] - b[0]; }).map(function (x) { return x[1]; });
    }
    var vis = all.filter(shown), list = vis.length ? vis : all;
    var n = s.nth || 1;
    return list[n > 0 ? n - 1 : list.length + n] || null;   // nth: -1 = 마지막
  }

  // 목표 요소 가시성: 있음 / 화면 안 / 가려지지 않음
  function visibility(win, s) {
    var el = typeof s === 'string' ? win.document.querySelector(s) : findEl(win.document, s);
    if (!el) return { found: false, visible: false };
    var r = el.getBoundingClientRect(), cs = win.getComputedStyle(el);
    var shown = r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
    var inView = shown && r.bottom > 0 && r.right > 0 && r.top < win.innerHeight && r.left < win.innerWidth;
    var covered = false;
    if (inView) {
      var c = center(r), hit = win.document.elementFromPoint(Math.min(Math.max(c.x, 0), win.innerWidth - 1), Math.min(Math.max(c.y, 0), win.innerHeight - 1));
      covered = !(hit && (hit === el || el.contains(hit) || hit.contains(el)));
    }
    return { found: true, visible: shown && inView && !covered, inView: inView, covered: covered,
      w: Math.round(r.width), h: Math.round(r.height), contrast: shown ? contrast(win, el) : null };
  }

  function newResult(scn, mode) {
    return { scenario: scn.id, name: scn.name, mode: mode, freq: scn.freq_per_day || 0,
      clicks: 0, keys: 0, scrolls: 0, distance: 0, fitts: 0, regionMoves: 0, switches: 0,
      hiddenTargets: 0, wrongClicks: 0, blurs: 0, timeMs: 0, firstActionMs: null,
      path: [], marks: [], steps: [] };
  }

  function fire(win, el, type, p, extra) {
    var Ctor = /^pointer/.test(type) && win.PointerEvent ? win.PointerEvent : win.MouseEvent;
    var o = { bubbles: true, cancelable: true, view: win, clientX: p.x, clientY: p.y, button: 0 };
    for (var k in extra) o[k] = extra[k];
    el.dispatchEvent(new Ctor(type, o));
  }

  function parseKey(s) {
    var parts = s.toLowerCase().split('+'), key = parts.pop();
    return { key: key, ctrlKey: parts.indexOf('ctrl') >= 0, metaKey: parts.indexOf('meta') >= 0,
      shiftKey: parts.indexOf('shift') >= 0, altKey: parts.indexOf('alt') >= 0, count: parts.length + 1 };
  }

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  /* A. 자동 최단 경로: 단계를 순서대로 실행하며 이론 최소값 계산 */
  function runAuto(win, scn, opts) {
    opts = opts || {};
    var delay = opts.delay == null ? 250 : opts.delay, onMove = opts.onMove || function () {};
    var res = newResult(scn, 'auto'), d = win.document;
    var startEl = opts.start && d.querySelector(opts.start);
    var pos = startEl ? center(startEl.getBoundingClientRect()) : { x: win.innerWidth / 2, y: win.innerHeight - 40 };
    res.path.push([pos.x, pos.y]);
    var i = 0;

    function step() {
      if (i >= scn.steps.length) return Promise.resolve(res);
      var s = scn.steps[i++], before = stateSig(win), info = { note: s.note || s.action, action: s.action };
      var vis = s.target ? visibility(win, s) : null;
      if (vis) { info.visible = vis.visible; info.w = vis.w; info.h = vis.h; info.contrast = vis.contrast; }
      if (s.target && !vis.found) { info.error = '요소 없음: ' + s.target; res.steps.push(info); res.error = info.error; return Promise.resolve(res); }
      var el = s.target && findEl(d, s);

      if (el && vis && !vis.visible) {
        res.hiddenTargets++;
        if (!vis.inView) { el.scrollIntoView({ block: 'center' }); res.scrolls++; info.scrolled = true; }
      }

      if (s.action === 'click' || s.action === 'select') {
        var r = el.getBoundingClientRect(), p = center(r), dd = dist(pos, p);
        res.distance += dd; res.fitts += fitts(dd, r);
        if (region(win, pos) !== region(win, p)) res.regionMoves++;
        info.distance = Math.round(dd); info.fitts = Math.round(fitts(dd, r) * 100) / 100;
        pos = p; res.path.push([p.x, p.y]); res.marks.push([p.x, p.y, i]);
        onMove(p, i);
        fire(win, el, 'pointerdown', p); fire(win, el, 'mousedown', p);
        if (el.focus) el.focus();
        fire(win, el, 'pointerup', p); fire(win, el, 'mouseup', p);
        if (s.action === 'click') fire(win, el, 'click', p);
        else { el.value = s.value; el.dispatchEvent(new win.Event('change', { bubbles: true })); res.clicks++; }   // 목록 열기 + 고르기 = 2회
        res.clicks++;
      } else if (s.action === 'type') {
        if (el.focus) el.focus();
        el.value = (el.value || '') + s.text;
        el.dispatchEvent(new win.Event('input', { bubbles: true }));
        res.keys += s.text.length;
      } else if (s.action === 'key') {
        var k = parseKey(s.key), tgt = d.activeElement || d.body;
        tgt.dispatchEvent(new win.KeyboardEvent('keydown', { key: k.key, ctrlKey: k.ctrlKey, metaKey: k.metaKey, shiftKey: k.shiftKey, altKey: k.altKey, bubbles: true, cancelable: true }));
        res.keys += k.count;
      }
      return wait(delay).then(function () {
        if (stateSig(win) !== before) { res.switches++; info.switched = true; }
        res.steps.push(info);
        return step();
      });
    }
    return step();
  }

  /* B. 사람 수행 기록: 실제 조작을 기록하고 단계 목표를 눌렀는지 따라간다 */
  function recordHuman(win, scn, opts) {
    opts = opts || {};
    var res = newResult(scn, 'human'), d = win.document, i = 0, t0 = performance.now();
    var last = null, lastClick = null, sig = stateSig(win), done = false;
    var onStep = opts.onStep || function () {}, onDone = opts.onDone || function () {};

    function stamp() { if (res.firstActionMs == null) res.firstActionMs = Math.round(performance.now() - t0); }
    function cur() { return scn.steps[i]; }
    function checkSwitch() { var s = stateSig(win); if (s !== sig) { res.switches++; sig = s; } }
    function advance() {
      i++; onStep(i);
      if (i >= scn.steps.length) finish();
    }
    function finish() {
      if (done) return; done = true;
      res.timeMs = Math.round(performance.now() - t0);
      detach(); onDone(res);
    }
    function matches(el, s) { var t = s && findEl(d, s); return !!(t && el && (el === t || t.contains(el))); }

    function mm(e) {
      var p = { x: e.clientX, y: e.clientY };
      if (last) res.distance += dist(last, p);
      last = p;
      if (res.path.length === 0 || dist({ x: res.path[res.path.length - 1][0], y: res.path[res.path.length - 1][1] }, p) > 4) res.path.push([p.x, p.y]);
    }
    function md(e) {
      stamp();
      var p = { x: e.clientX, y: e.clientY }, s = cur();
      res.clicks++;
      var tgtEl = e.target, r = tgtEl.getBoundingClientRect();
      if (lastClick) {
        res.fitts += fitts(dist(lastClick, p), r);
        if (region(win, lastClick) !== region(win, p)) res.regionMoves++;
      }
      lastClick = p;
      res.marks.push([p.x, p.y, res.marks.length + 1]);
      if (s && s.action === 'click' && matches(tgtEl, s)) {
        setTimeout(function () { checkSwitch(); advance(); }, 0);
      } else if (!(s && (s.action === 'type' || s.action === 'select') && matches(tgtEl, s))) {
        res.wrongClicks++;
        setTimeout(checkSwitch, 0);
      }
    }
    function kd(e) {
      stamp();
      res.keys++;
      setTimeout(checkSwitch, 0);
      var s = cur();
      if (s && s.action === 'key') {
        var k = parseKey(s.key);
        if (e.key.toLowerCase() === k.key && !!(e.ctrlKey || e.metaKey) === !!(k.ctrlKey || k.metaKey)) setTimeout(function () { checkSwitch(); advance(); }, 0);
      }
    }
    function inp(e) {
      setTimeout(checkSwitch, 0);
      var s = cur();
      if (s && s.action === 'type' && matches(e.target, s) && (e.target.value || '').indexOf(s.text) >= 0) advance();
      else if (s && s.action === 'select' && matches(e.target, s) && e.target.value === s.value) advance();
    }
    function wh() { res.scrolls++; }
    function bl() { res.blurs++; }
    function vc() { if (d.visibilityState === 'hidden') res.blurs++; }

    function detach() {
      d.removeEventListener('mousemove', mm, true); d.removeEventListener('mousedown', md, true);
      d.removeEventListener('keydown', kd, true); d.removeEventListener('input', inp, true); d.removeEventListener('change', inp, true);
      d.removeEventListener('wheel', wh, true); win.removeEventListener('blur', bl);
      d.removeEventListener('visibilitychange', vc);
    }
    d.addEventListener('mousemove', mm, true); d.addEventListener('mousedown', md, true);
    d.addEventListener('keydown', kd, true); d.addEventListener('input', inp, true); d.addEventListener('change', inp, true);
    d.addEventListener('wheel', wh, { capture: true, passive: true }); win.addEventListener('blur', bl);
    d.addEventListener('visibilitychange', vc);
    onStep(0);
    return { stop: finish, get step() { return i; } };
  }

  /* C. 가시성 스냅샷: 첫 화면에서 각 단계 목표가 보이는지 */
  function snapshot(win, scn) {
    return scn.steps.filter(function (s) { return s.target; }).map(function (s, n) {
      var v = visibility(win, s);
      return { step: n + 1, note: s.note, target: s.target, atStart: v.visible, w: v.w, h: v.h, contrast: v.contrast };
    });
  }

  root.UXTracker = { runAuto: runAuto, recordHuman: recordHuman, snapshot: snapshot, visibility: visibility };
})(typeof window !== 'undefined' ? window : this);
