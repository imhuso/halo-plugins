/* 开发工具箱 —— 纯前端，输入来自原生搜索框（halo.searchBar.onChange）+ 剪贴板兜底。
   每个工具是 { id, name, ico, hint, noInput, run(input, mount) }；输出统一点击复制。 */
(function () {
  'use strict';
  var halo = window.halo;
  var H = globalThis.DevHash;
  var primaryCopy = null; // 回车复制目标：每次渲染由首个可复制项或工具显式登记

  /* ───────────── DOM 工具 ───────────── */
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === 'class') n.className = attrs[k];
      else if (k === 'html') n.innerHTML = attrs[k];
      else if (k === 'text') n.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2).toLowerCase(), attrs[k]);
      else if (attrs[k] != null) n.setAttribute(k, attrs[k]);
    }
    if (kids != null) (Array.isArray(kids) ? kids : [kids]).forEach(function (c) {
      if (c == null) return;
      n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return n;
  }
  function escHTML(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /* ───────────── 复制反馈 ───────────── */
  function flash(node) {
    node.classList.add('copied');
    setTimeout(function () { node.classList.remove('copied'); }, 950);
  }
  function copy(text, node) {
    if (halo && halo.clipboard) {
      halo.clipboard.write({ text: String(text) }).then(function () {
        if (node) flash(node);
        halo.toast && halo.toast('success', '已复制');
      })['catch'](function (e) { halo.toast && halo.toast('error', '复制失败：' + e); });
    } else {
      try { navigator.clipboard.writeText(String(text)); if (node) flash(node); } catch (e) {}
    }
  }

  /* ───────────── 渲染部件 ───────────── */
  function card(title, bodyKids, headExtra) {
    var head = el('div', { class: 'card-head' }, [el('span', { class: 'card-title', text: title })]);
    if (headExtra) { head.appendChild(el('span', { class: 'spacer' })); head.appendChild(headExtra); }
    return el('div', { class: 'card' }, [head, el('div', { class: 'card-body' }, bodyKids)]);
  }
  function row(label, value, opts) {
    opts = opts || {};
    var val = el('div', { class: 'row-value' + (opts.wrap ? ' wrap' : '') });
    if (opts.html) val.innerHTML = opts.html; else val.textContent = value;
    var cv = opts.copy != null ? opts.copy : value;
    if (primaryCopy == null) primaryCopy = cv;
    var r = el('div', { class: 'row' }, [el('div', { class: 'row-label', text: label }), val]);
    r.addEventListener('click', function (e) {
      if (window.getSelection && String(window.getSelection()).length > 0) return; // 选文本不触发复制
      copy(cv, r);
    });
    return r;
  }
  function codeblock(raw, highlightedHTML) {
    if (primaryCopy == null) primaryCopy = raw;
    var pre = el('pre');
    if (highlightedHTML) pre.innerHTML = highlightedHTML; else pre.textContent = raw;
    var block = el('div', { class: 'codeblock' }, [pre, el('span', { class: 'copy-tag', text: '点击复制' })]);
    block.addEventListener('click', function () {
      if (window.getSelection && String(window.getSelection()).length > 0) return;
      copy(raw, block);
    });
    return block;
  }
  function errbox(title, detail) {
    var em = el('div', { class: 'em' });
    em.appendChild(el('b', { text: title }));
    if (detail) { em.appendChild(el('br')); em.appendChild(document.createTextNode(detail)); }
    return el('div', { class: 'errbox' }, [el('span', { class: 'ei', text: '⚠' }), em]);
  }
  function empty(icon, msg) {
    return el('div', { class: 'empty' }, [el('span', { class: 'big', text: icon }), msg]);
  }
  function seg(options, current, onPick) {
    var s = el('div', { class: 'seg' });
    options.forEach(function (o) {
      var b = el('button', { class: o.value === current ? 'on' : '', text: o.label });
      b.addEventListener('click', function () { onPick(o.value); });
      s.appendChild(b);
    });
    return s;
  }
  function badge(text, kind) { return el('span', { class: 'badge ' + (kind || 'acc'), text: text }); }

  /* ───────────── 编码工具函数 ───────────── */
  function bytesToB64(bytes) { var s = ''; for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); }
  function utf8ToB64(str) { return bytesToB64(new TextEncoder().encode(str)); }
  function b64ToBytes(b64) {
    var bin = atob(b64.replace(/\s+/g, ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  function b64ToUtf8(b64) { return new TextDecoder('utf-8', { fatal: true }).decode(b64ToBytes(b64)); }
  function b64url(b64) { return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function b64urlToBytes(s) {
    s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
    return b64ToBytes(s);
  }

  /* ───────────── JSON 高亮 ───────────── */
  function highlightJSON(jsonStr) {
    var esc = escHTML(jsonStr);
    return esc.replace(/("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false)\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+\-]?\d+)?)/g,
      function (m) {
        var cls = 'tok-num';
        if (m[0] === '"') cls = /:\s*$/.test(m) ? 'tok-key' : 'tok-str';
        else if (m === 'true' || m === 'false') cls = 'tok-bool';
        else if (m === 'null') cls = 'tok-null';
        return '<span class="' + cls + '">' + m + '</span>';
      });
  }

  /* ───────────── 各工具实现 ───────────── */

  function renderJSON(input, mount, opts) {
    opts = opts || {};
    if (!input) { mount.appendChild(empty('{ }', '粘贴 JSON 文本，自动美化、校验、压缩、排序键')); return; }
    var data;
    try { data = JSON.parse(input); }
    catch (e) {
      var pos = String(e.message).match(/position (\d+)/);
      var loc = '';
      if (pos) {
        var idx = +pos[1], line = 1, col = 1;
        for (var i = 0; i < idx && i < input.length; i++) { if (input[i] === '\n') { line++; col = 1; } else col++; }
        loc = '第 ' + line + ' 行，第 ' + col + ' 列';
      }
      mount.appendChild(errbox('JSON 解析失败', e.message + (loc ? '（' + loc + '）' : '')));
      return;
    }
    var mode = opts.mode || 'pretty';
    var viewData = mode === 'sort' ? sortDeep(data) : data;
    var out = mode === 'min' ? JSON.stringify(data) : JSON.stringify(viewData, null, 2);
    primaryCopy = out; // 回车复制：当前模式的完整结果
    var ctrl = seg([
      { value: 'pretty', label: '美化' }, { value: 'min', label: '压缩' }, { value: 'sort', label: '排序键' }
    ], mode, function (m) { renderTool('json', input, mount, { mode: m }); });
    var copyBtn = el('button', { class: 'mini-btn', text: '复制' });
    copyBtn.addEventListener('click', function () { copy(out, copyBtn); });
    var head = el('div', { class: 'card-head' }, [
      el('span', { class: 'card-title', text: 'JSON' }), el('span', { class: 'spacer' }), ctrl, copyBtn
    ]);
    // 美化/排序 → 可折叠树；压缩 → 单行高亮代码块
    var body;
    if (mode === 'min') {
      body = el('div', { class: 'card-body' }, [codeblock(out, highlightJSON(out))]);
    } else {
      var tree = jsonTree(viewData);
      var foldBar = el('div', { class: 'foldbar' }, [
        miniBtn('全部展开', function () { setAllCollapsed(tree, false); }),
        miniBtn('全部折叠', function () { setAllCollapsed(tree, true); })
      ]);
      body = el('div', { class: 'card-body jbody' }, [foldBar, tree]);
    }
    mount.appendChild(el('div', { class: 'card' }, [head, body]));
    // 校验摘要进底部状态栏（常驻可见），不再跟着输出区滚动
    setStatus([
      '类型：', el('b', { text: typeLabel(data) }),
      badge('有效 · ' + countNodes(data) + ' 节点 · ' + out.length + ' 字符', 'ok'),
      el('span', { class: 'spacer' }),
      el('span', { class: 'muted', text: '回车复制 · 点 ▸ 折叠' })
    ]);
  }

  function miniBtn(label, onClick) {
    var b = el('button', { class: 'mini-btn', text: label });
    b.addEventListener('click', onClick);
    return b;
  }
  function setAllCollapsed(root, collapsed) {
    [].forEach.call(root.querySelectorAll('.jnode'), function (n) {
      n.classList.toggle('collapsed', collapsed);
      var tg = n.querySelector(':scope > .jbranch > .jtoggle');
      if (tg) tg.textContent = collapsed ? '▸' : '▾';
    });
  }

  /* JSON 可折叠树：对象/数组带 ▸/▾ 开合，叶子按类型上色 */
  function jsonTree(value) {
    var root = el('div', { class: 'jtree' });
    root.appendChild(buildJNode(null, value, true));
    return root;
  }
  function jLeaf(v) {
    var cls, t;
    if (typeof v === 'string') { cls = 'tok-str'; t = JSON.stringify(v); }
    else if (v === null) { cls = 'tok-null'; t = 'null'; }
    else if (typeof v === 'boolean') { cls = 'tok-bool'; t = String(v); }
    else { cls = 'tok-num'; t = String(v); }
    return el('span', { class: 'jleaf ' + cls, text: t });
  }
  function buildJNode(key, value, last) {
    var isArr = Array.isArray(value);
    var isObj = value && typeof value === 'object';
    function keyEl() { return key == null ? null : el('span', { class: 'tok-key', text: JSON.stringify(key) + ': ' }); }
    if (!isObj || (isArr ? value.length === 0 : Object.keys(value).length === 0)) {
      var leafRow = el('div', { class: 'jrow' });
      var ke = keyEl(); if (ke) leafRow.appendChild(ke);
      leafRow.appendChild(isObj ? el('span', { class: 'jbrace', text: isArr ? '[]' : '{}' }) : jLeaf(value));
      if (!last) leafRow.appendChild(el('span', { class: 'jcomma', text: ',' }));
      return leafRow;
    }
    var keys = isArr ? value.map(function (_, i) { return i; }) : Object.keys(value);
    var open = isArr ? '[' : '{', close = isArr ? ']' : '}';
    var wrap = el('div', { class: 'jnode' });
    var toggle = el('span', { class: 'jtoggle', text: '▾' });
    var branch = el('div', { class: 'jrow jbranch' }, [toggle]);
    var ke2 = keyEl(); if (ke2) branch.appendChild(ke2);
    branch.appendChild(el('span', { class: 'jbrace', text: open }));
    branch.appendChild(el('span', { class: 'jsummary', text: ' ' + keys.length + (isArr ? ' 项 ' : ' 键 ') }));
    branch.appendChild(el('span', { class: 'jbrace jclose-inline', text: close + (last ? '' : ',') }));
    var kids = el('div', { class: 'jkids' });
    keys.forEach(function (k, i) { kids.appendChild(buildJNode(isArr ? null : k, value[k], i === keys.length - 1)); });
    var closeRow = el('div', { class: 'jrow jclose' }, [el('span', { class: 'jbrace', text: close + (last ? '' : ',') })]);
    wrap.appendChild(branch); wrap.appendChild(kids); wrap.appendChild(closeRow);
    branch.addEventListener('click', function () {
      if (window.getSelection && String(window.getSelection()).length > 0) return;
      var c = !wrap.classList.contains('collapsed');
      wrap.classList.toggle('collapsed', c);
      toggle.textContent = c ? '▸' : '▾';
    });
    return wrap;
  }
  function sortDeep(v) {
    if (Array.isArray(v)) return v.map(sortDeep);
    if (v && typeof v === 'object') {
      return Object.keys(v).sort().reduce(function (o, k) { o[k] = sortDeep(v[k]); return o; }, {});
    }
    return v;
  }
  function countNodes(v) {
    if (Array.isArray(v)) return v.reduce(function (a, x) { return a + countNodes(x); }, 1);
    if (v && typeof v === 'object') return Object.keys(v).reduce(function (a, k) { return a + countNodes(v[k]); }, 1);
    return 1;
  }
  function typeLabel(v) {
    if (Array.isArray(v)) return 'Array(' + v.length + ')';
    if (v === null) return 'null';
    if (typeof v === 'object') return 'Object(' + Object.keys(v).length + ' 键)';
    return typeof v;
  }

  function renderJWT(input, mount) {
    if (!input) { mount.appendChild(empty('🔑', '粘贴 JWT（xxxxx.yyyyy.zzzzz），解码 Header 与 Payload')); return; }
    var parts = input.trim().split('.');
    if (parts.length < 2 || parts.length > 3) { mount.appendChild(errbox('不是合法 JWT', 'JWT 应由 2~3 段以点分隔的 Base64URL 组成')); return; }
    function decodePart(p, name) {
      try {
        var json = new TextDecoder('utf-8', { fatal: false }).decode(b64urlToBytes(p));
        var obj = JSON.parse(json);
        return obj;
      } catch (e) { mount.appendChild(errbox(name + ' 解码失败', e.message)); return null; }
    }
    var header = decodePart(parts[0], 'Header');
    var payload = decodePart(parts[1], 'Payload');
    if (header) {
      var hExtra = header.alg ? badge(header.alg, 'acc') : null;
      var hOut = JSON.stringify(header, null, 2);
      mount.appendChild(card('Header', [codeblock(hOut, highlightJSON(hOut))], hExtra));
    }
    if (payload) {
      var rows = [];
      var claimNames = { iss: '签发者', sub: '主题', aud: '受众', exp: '过期', nbf: '生效', iat: '签发', jti: 'JWT ID' };
      var pOut = JSON.stringify(payload, null, 2);
      var pExtra = null;
      if (typeof payload.exp === 'number') {
        var expired = payload.exp * 1000 < Date.now();
        pExtra = expired ? badge('已过期', 'err') : badge('有效', 'ok');
      }
      rows.push(codeblock(pOut, highlightJSON(pOut)));
      ['iat', 'nbf', 'exp'].forEach(function (k) {
        if (typeof payload[k] === 'number') {
          var d = new Date(payload[k] * 1000);
          rows.push(row(claimNames[k] + ' ' + k, fmtLocal(d) + '  （' + relTime(d.getTime()) + '）', { copy: d.toISOString() }));
        }
      });
      mount.appendChild(card('Payload', rows, pExtra));
    }
    if (parts.length === 3) {
      mount.appendChild(el('div', { class: 'note' }, ['Signature：', el('code', { text: parts[2].slice(0, 32) + (parts[2].length > 32 ? '…' : '') }), '　（本工具不验证签名，需密钥）']));
    }
  }

  function renderBase64(input, mount) {
    if (!input) { mount.appendChild(empty('⇄', '文本 ↔ Base64，自动尝试两个方向，含 URL 安全变体')); return; }
    // 编码
    var enc = utf8ToB64(input);
    mount.appendChild(card('编码（文本 → Base64）', [
      row('标准', enc),
      row('URL 安全', b64url(enc))
    ]));
    // 解码（尽力而为）
    var decoded = null, decErr = null;
    var cleaned = input.replace(/\s+/g, '');
    if (/^[A-Za-z0-9+/=]+$/.test(cleaned) || /^[A-Za-z0-9_-]+={0,2}$/.test(cleaned)) {
      try { decoded = new TextDecoder('utf-8', { fatal: true }).decode(b64urlToBytes(cleaned)); }
      catch (e) { decErr = e.message; }
    } else { decErr = '输入含非 Base64 字符'; }
    if (decoded != null) {
      mount.appendChild(card('解码（Base64 → 文本）', [codeblock(decoded)], badge('解码成功', 'ok')));
    } else {
      mount.appendChild(el('div', { class: 'note' }, ['解码：', el('span', { class: 'muted', text: decErr })]));
    }
  }

  function renderURL(input, mount) {
    if (!input) { mount.appendChild(empty('%', 'URL 编码/解码，并拆解查询参数')); return; }
    mount.appendChild(card('编/解码', [
      row('编码', encodeURIComponent(input)),
      row('解码', safeDecodeURI(input))
    ]));
    // 查询参数拆解
    var qs = input;
    var qIdx = input.indexOf('?');
    if (qIdx >= 0) qs = input.slice(qIdx + 1);
    if (/=/.test(qs) && /[?&]|^[^=]+=/.test(input)) {
      var rows = [];
      qs.split('&').forEach(function (pair) {
        if (!pair) return;
        var eq = pair.indexOf('=');
        var k = eq >= 0 ? pair.slice(0, eq) : pair;
        var v = eq >= 0 ? pair.slice(eq + 1) : '';
        rows.push(row(decodeURISafe(k), decodeURISafe(v) || '（空）', { copy: decodeURISafe(v) }));
      });
      if (rows.length) mount.appendChild(card('查询参数（' + rows.length + '）', rows));
    }
  }
  function safeDecodeURI(s) { try { return decodeURIComponent(s); } catch (e) { return '（无法解码：含非法转义）'; } }
  function decodeURISafe(s) { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch (e) { return s; } }

  function renderTimestamp(input, mount) {
    var now = Date.now();
    // 当前时间卡片
    mount.appendChild(card('当前时间', [
      row('Unix 秒', Math.floor(now / 1000)),
      row('Unix 毫秒', now),
      row('ISO 8601', new Date(now).toISOString()),
      row('本地时间', fmtLocal(new Date(now)))
    ], (function () { var b = el('button', { class: 'btn plain', text: '用现在' }); b.addEventListener('click', function () { setInputExternal(String(Math.floor(now / 1000))); }); return b; })()));

    if (!input) { mount.appendChild(el('div', { class: 'note' }, '输入时间戳（秒/毫秒）或日期字符串以转换')); return; }
    var t = input.trim(), d = null, kind = '';
    if (/^\d+$/.test(t)) {
      var num = Number(t);
      if (t.length >= 12) { d = new Date(num); kind = '毫秒时间戳'; }
      else { d = new Date(num * 1000); kind = '秒时间戳'; }
    } else {
      var parsed = Date.parse(t);
      if (!isNaN(parsed)) { d = new Date(parsed); kind = '日期字符串'; }
    }
    if (!d || isNaN(d.getTime())) { mount.appendChild(errbox('无法解析', '支持：10 位秒 / 13 位毫秒 / ISO 等日期字符串')); return; }
    mount.appendChild(card('解析结果 · ' + kind, [
      row('Unix 秒', Math.floor(d.getTime() / 1000)),
      row('Unix 毫秒', d.getTime()),
      row('ISO 8601', d.toISOString()),
      row('本地时间', fmtLocal(d)),
      row('UTC', d.toUTCString()),
      row('相对', relTime(d.getTime()))
    ], badge(relTime(d.getTime()), 'acc')));
  }
  function fmtLocal(d) {
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' +
      p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  function relTime(ms) {
    var diff = ms - Date.now(), abs = Math.abs(diff), suf = diff >= 0 ? '后' : '前';
    var units = [['年', 31536e6], ['天', 864e5], ['小时', 36e5], ['分钟', 6e4], ['秒', 1e3]];
    for (var i = 0; i < units.length; i++) if (abs >= units[i][1]) return Math.round(abs / units[i][1]) + ' ' + units[i][0] + suf;
    return '刚刚';
  }

  function renderHash(input, mount, opts) {
    opts = opts || {};
    if (!input) { mount.appendChild(empty('#', '输入文本，计算 MD5 / SHA 摘要（UTF-8）')); return; }
    var upper = !!opts.upper;
    function h(v) { return upper ? v.toUpperCase() : v; }
    var ctrl = seg([{ value: 'lower', label: '小写' }, { value: 'upper', label: '大写' }], upper ? 'upper' : 'lower',
      function (m) { renderTool('hash', input, mount, { upper: m === 'upper' }); });
    var head = el('div', { class: 'card-head' }, [el('span', { class: 'card-title', text: '摘要 · ' + new TextEncoder().encode(input).length + ' 字节' }), el('span', { class: 'spacer' }), ctrl]);
    var body = el('div', { class: 'card-body' }, [
      row('MD5', h(H.md5(input))),
      row('SHA-1', h(H.sha1(input))),
      row('SHA-256', h(H.sha256(input)), { wrap: true }),
      row('SHA-512', h(H.sha512(input)), { wrap: true })
    ]);
    mount.appendChild(el('div', { class: 'card' }, [head, body]));
  }

  function renderUUID(input, mount) {
    function uuid() {
      var b = crypto.getRandomValues(new Uint8Array(16));
      b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
      var h = []; for (var i = 0; i < 16; i++) h.push(b[i].toString(16).padStart(2, '0'));
      return h.slice(0, 4).join('') + '-' + h.slice(4, 6).join('') + '-' + h.slice(6, 8).join('') + '-' + h.slice(8, 10).join('') + '-' + h.slice(10, 16).join('');
    }
    function randHex(n) { var b = crypto.getRandomValues(new Uint8Array(n)); return [].map.call(b, function (x) { return x.toString(16).padStart(2, '0'); }).join(''); }
    function randPwd(n) {
      var sets = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_=+';
      var b = crypto.getRandomValues(new Uint8Array(n)), o = '';
      for (var i = 0; i < n; i++) o += sets[b[i] % sets.length];
      return o;
    }
    function section(title, items) {
      var rows = items.map(function (v) { return row('', v, { copy: v }); });
      var allBtn = el('button', { class: 'btn plain', text: '复制全部' });
      allBtn.addEventListener('click', function () { copy(items.join('\n'), allBtn); });
      return card(title, rows, items.length > 1 ? allBtn : null);
    }
    var box = el('div', { class: 'card' });
    function rebuild() {
      box.innerHTML = '';
      var btns = el('div', { class: 'btns' });
      [['UUID ×1', function () { render([uuid()]); }],
       ['UUID ×5', function () { render(times(5, uuid)); }],
       ['UUID ×10', function () { render(times(10, uuid)); }]].forEach(function (b) {
        var btn = el('button', { class: 'btn', text: b[0] }); btn.addEventListener('click', b[1]); btns.appendChild(btn);
      });
      [['随机 Hex 32', function () { render([randHex(16)]); }],
       ['强密码 16', function () { render([randPwd(16)]); }],
       ['强密码 24', function () { render([randPwd(24)]); }]].forEach(function (b) {
        var btn = el('button', { class: 'btn plain', text: b[0] }); btn.addEventListener('click', b[1]); btns.appendChild(btn);
      });
      box.appendChild(el('div', { class: 'card-head' }, [el('span', { class: 'card-title', text: '生成器' })]));
      box.appendChild(el('div', { class: 'card-body' }, [btns, resultMount]));
    }
    var resultMount = el('div');
    function render(items) {
      resultMount.innerHTML = '';
      resultMount.appendChild(el('div', { class: 'card-body' }, items.map(function (v) { return row('', v, { copy: v }); })));
      var allBtn = el('button', { class: 'btn plain', text: '复制全部 ' + items.length + ' 条' });
      allBtn.addEventListener('click', function () { copy(items.join('\n'), allBtn); });
      if (items.length > 1) resultMount.appendChild(el('div', { class: 'btns' }, [allBtn]));
    }
    function times(n, fn) { var a = []; for (var i = 0; i < n; i++) a.push(fn()); return a; }
    rebuild();
    render([uuid()]);
    mount.appendChild(box);
    mount.appendChild(el('div', { class: 'note' }, 'UUID v4（随机）· 密码已排除易混字符 0/O/1/l/I'));
  }

  function renderRadix(input, mount) {
    if (!input) { mount.appendChild(empty('01', '输入数字（支持 0x / 0b / 0o 前缀），转 十/十六/二/八 进制')); return; }
    var t = input.trim().replace(/\s+/g, ''), val, base = 10;
    try {
      if (/^[+-]?0x[0-9a-f]+$/i.test(t)) { base = 16; val = BigInt(t); }
      else if (/^[+-]?0b[01]+$/i.test(t)) { base = 2; val = BigInt(t); }
      else if (/^[+-]?0o[0-7]+$/i.test(t)) { base = 8; val = BigInt(t); }
      else if (/^[+-]?\d+$/.test(t)) { base = 10; val = BigInt(t); }
      else throw new Error('无法识别为整数');
    } catch (e) { mount.appendChild(errbox('无法解析', '支持十进制或 0x/0b/0o 前缀整数')); return; }
    var neg = val < 0n, abs = neg ? -val : val;
    var sign = neg ? '-' : '';
    mount.appendChild(card('进制转换 · 源 ' + base + ' 进制', [
      row('十进制', val.toString(10)),
      row('十六进制', sign + '0x' + abs.toString(16)),
      row('二进制', sign + '0b' + abs.toString(2)),
      row('八进制', sign + '0o' + abs.toString(8))
    ]));
    // ASCII / Unicode 字符
    if (val >= 0n && val <= 0x10FFFFn) {
      try {
        var ch = String.fromCodePoint(Number(val));
        mount.appendChild(card('字符', [
          row('字符', ch === ' ' ? '（空格）' : ch, { copy: ch }),
          row('Unicode', 'U+' + abs.toString(16).toUpperCase().padStart(4, '0'))
        ]));
      } catch (e) {}
    }
  }

  function renderColor(input, mount) {
    if (!input) { mount.appendChild(empty('🎨', '输入颜色：#hex / rgb() / hsl()，互转并预览')); return; }
    var c = parseColor(input);
    if (!c) { mount.appendChild(errbox('无法解析颜色', '支持 #RGB #RRGGBB #RRGGBBAA rgb() rgba() hsl() hsla()')); return; }
    var hsl = rgbToHsl(c.r, c.g, c.b);
    var hex = '#' + toHex(c.r) + toHex(c.g) + toHex(c.b) + (c.a < 1 ? toHex(Math.round(c.a * 255)) : '');
    var rgbStr = c.a < 1 ? 'rgba(' + c.r + ', ' + c.g + ', ' + c.b + ', ' + round(c.a, 2) + ')' : 'rgb(' + c.r + ', ' + c.g + ', ' + c.b + ')';
    var hslStr = c.a < 1 ? 'hsla(' + hsl[0] + ', ' + hsl[1] + '%, ' + hsl[2] + '%, ' + round(c.a, 2) + ')' : 'hsl(' + hsl[0] + ', ' + hsl[1] + '%, ' + hsl[2] + '%)';
    var sw = el('div', { class: 'swatch' });
    sw.style.background = 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + c.a + ')';
    mount.appendChild(el('div', { class: 'card' }, [el('div', { class: 'card-body' }, [sw])]));
    mount.appendChild(card('转换', [
      row('HEX', hex.toUpperCase()),
      row('RGB', rgbStr),
      row('HSL', hslStr)
    ]));
  }
  function toHex(n) { return Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0'); }
  function round(n, d) { var p = Math.pow(10, d); return Math.round(n * p) / p; }
  function parseColor(s) {
    s = s.trim(); var m;
    if (m = s.match(/^#([0-9a-f]{3,8})$/i)) {
      var h = m[1];
      if (h.length === 3 || h.length === 4) h = h.split('').map(function (x) { return x + x; }).join('');
      if (h.length === 6) h += 'ff';
      if (h.length !== 8) return null;
      return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: parseInt(h.slice(6, 8), 16) / 255 };
    }
    if (m = s.match(/^rgba?\(([^)]+)\)$/i)) {
      var p = m[1].split(/[,\s/]+/).filter(Boolean);
      return { r: +p[0], g: +p[1], b: +p[2], a: p[3] !== undefined ? +p[3] : 1 };
    }
    if (m = s.match(/^hsla?\(([^)]+)\)$/i)) {
      var q = m[1].split(/[,\s/]+/).filter(Boolean).map(parseFloat);
      var rgb = hslToRgb(q[0], q[1], q[2]);
      return { r: rgb[0], g: rgb[1], b: rgb[2], a: q[3] !== undefined ? q[3] : 1 };
    }
    return null;
  }
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), h, s, l = (max + min) / 2;
    if (max === min) { h = s = 0; }
    else {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return [Math.round(h * 360), Math.round(s * 100), Math.round(l * 100)];
  }
  function hslToRgb(h, s, l) {
    h /= 360; s /= 100; l /= 100;
    var r, g, b;
    if (s === 0) { r = g = b = l; }
    else {
      var hue2rgb = function (p, q, t) {
        if (t < 0) t += 1; if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
      };
      var q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
      r = hue2rgb(p, q, h + 1 / 3); g = hue2rgb(p, q, h); b = hue2rgb(p, q, h - 1 / 3);
    }
    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
  }

  function renderCase(input, mount) {
    if (!input) { mount.appendChild(empty('Aa', '输入文本，转换各种命名风格')); return; }
    var w = input
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .split(/[^a-zA-Z0-9]+/).filter(Boolean);
    if (!w.length) { mount.appendChild(errbox('无可转换内容', '请输入含字母/数字的文本')); return; }
    var lw = w.map(function (x) { return x.toLowerCase(); });
    var cap = function (x) { return x.charAt(0).toUpperCase() + x.slice(1); };
    mount.appendChild(card('命名风格', [
      row('camelCase', lw[0] + lw.slice(1).map(cap).join('')),
      row('PascalCase', lw.map(cap).join('')),
      row('snake_case', lw.join('_')),
      row('kebab-case', lw.join('-')),
      row('CONSTANT', lw.join('_').toUpperCase()),
      row('Title Case', lw.map(cap).join(' ')),
      row('Sentence', cap(lw.join(' '))),
      row('全小写', input.toLowerCase()),
      row('全大写', input.toUpperCase())
    ]));
  }

  function renderEscape(input, mount) {
    if (!input) { mount.appendChild(empty('\\u', 'Unicode / JSON 字符串 / HTML 实体 转义与反转义')); return; }
    // Unicode
    var uniEsc = ''; for (var i = 0; i < input.length; i++) { var c = input.charCodeAt(i); uniEsc += c > 126 ? '\\u' + c.toString(16).padStart(4, '0') : input[i]; }
    var uniUn = input.replace(/\\u([0-9a-fA-F]{4})/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
      .replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\r/g, '\r');
    mount.appendChild(card('Unicode', [row('转义', uniEsc, { wrap: true }), row('反转义', uniUn, { wrap: true })]));
    // JSON 字符串
    var jsonEsc = JSON.stringify(input);
    var jsonUn = (function () { try { return JSON.parse(input.trim()[0] === '"' ? input : '"' + input + '"'); } catch (e) { return '（无法解析）'; } })();
    mount.appendChild(card('JSON 字符串', [row('转义', jsonEsc, { wrap: true }), row('反转义', jsonUn, { wrap: true })]));
    // HTML 实体
    var htmlEsc = input.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    var htmlUn = input.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
    mount.appendChild(card('HTML 实体', [row('转义', htmlEsc, { wrap: true }), row('反转义', htmlUn, { wrap: true })]));
  }

  function renderCron(input, mount) {
    if (!input) { mount.appendChild(empty('⏱', '输入 5 段 cron 表达式：分 时 日 月 周')); return; }
    var f = input.trim().split(/\s+/);
    if (f.length !== 5) { mount.appendChild(errbox('字段数不对', 'cron 需 5 段：分 时 日 月 周（你给了 ' + f.length + ' 段）')); return; }
    var labels = ['分钟', '小时', '日', '月', '星期'];
    var ranges = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 6]];
    var ok = true, desc = [];
    f.forEach(function (part, i) {
      var d = describeField(part, ranges[i][0], ranges[i][1], i);
      if (d === null) ok = false;
      desc.push(d);
    });
    if (!ok) { mount.appendChild(errbox('表达式非法', '某字段无法解析，请检查取值范围')); return; }
    var human = cronHuman(f);
    mount.appendChild(card('解读', [row('表达式', f.join(' ')), row('含义', human, { wrap: true })], badge('5 段', 'acc')));
    var rows = [];
    labels.forEach(function (lab, i) { rows.push(row(lab, f[i] + '  →  ' + desc[i])); });
    mount.appendChild(card('字段', rows));
  }
  function describeField(part, lo, hi, idx) {
    var weekNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    if (part === '*') return '每' + ['分', '时', '日', '月', '周'][idx];
    var m;
    if (m = part.match(/^\*\/(\d+)$/)) return '每 ' + m[1] + ' ' + ['分钟', '小时', '日', '月', '周'][idx];
    if (m = part.match(/^(\d+)-(\d+)$/)) return m[1] + ' 到 ' + m[2];
    if (/^[\d,]+$/.test(part)) {
      var nums = part.split(',').map(Number);
      for (var i = 0; i < nums.length; i++) if (nums[i] < lo || nums[i] > hi) return null;
      if (idx === 4) return nums.map(function (n) { return weekNames[n % 7]; }).join('、');
      return nums.join('、');
    }
    if (/^\d+$/.test(part)) { var n = Number(part); if (n < lo || n > hi) return null; return idx === 4 ? weekNames[n % 7] : part; }
    return null;
  }
  function cronHuman(f) {
    var min = f[0], hr = f[1], dom = f[2], mon = f[3], dow = f[4];
    var s = '';
    if (min === '*' && hr === '*') s = '每分钟';
    else if (hr === '*' && /^\d+$/.test(min)) s = '每小时的第 ' + min + ' 分钟';
    else if (/^\d+$/.test(min) && /^\d+$/.test(hr)) s = '每天 ' + pad2(hr) + ':' + pad2(min);
    else if (min.indexOf('*/') === 0) s = '每 ' + min.slice(2) + ' 分钟';
    else s = min + ' 分 ' + hr + ' 时';
    if (dom !== '*') s += '，每月 ' + dom + ' 日';
    if (mon !== '*') s += '，' + mon + ' 月';
    if (dow !== '*') { var wn = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']; s += '，' + (/^\d$/.test(dow) ? wn[Number(dow) % 7] : '星期 ' + dow); }
    return s + ' 执行';
  }
  function pad2(n) { return String(n).padStart(2, '0'); }

  /* ───────────── 首页/自动识别 ───────────── */
  function renderHome(mount) {
    mount.appendChild(el('div', { class: 'home-hint', html: '在上方<b>搜索框输入</b>或点<b>粘贴</b>读取剪贴板，下方选择工具 →' }));
    var grid = el('div', { class: 'grid' });
    TOOLS.filter(function (t) { return t.id !== 'smart'; }).forEach(function (t) {
      var tile = el('div', { class: 'tile' }, [
        el('div', { class: 'tile-top' }, [el('span', { class: 'tile-ico', text: t.ico }), el('span', { class: 'tile-name', text: t.name })]),
        el('div', { class: 'tile-hint', text: t.hint })
      ]);
      tile.addEventListener('click', function () { setActive(t.id); });
      grid.appendChild(tile);
    });
    mount.appendChild(grid);
  }

  function detect(input) {
    var t = input.trim();
    if (!t) return null;
    // JWT
    if (/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]*)?$/.test(t)) {
      try { JSON.parse(new TextDecoder().decode(b64urlToBytes(t.split('.')[0]))); return 'jwt'; } catch (e) {}
    }
    // JSON
    if (/^[\[{]/.test(t) || /^"(?:[^"\\]|\\.)*"$/.test(t)) { try { JSON.parse(t); return 'json'; } catch (e) {} }
    // URL
    if (/^https?:\/\//i.test(t) || /%[0-9a-fA-F]{2}/.test(t)) return 'url';
    // 时间戳
    if (/^\d{10}$/.test(t) || /^\d{13}$/.test(t)) return 'timestamp';
    // 颜色
    if (/^#([0-9a-f]{3,8})$/i.test(t) || /^(rgb|hsl)a?\(/i.test(t)) return 'color';
    // 进制
    if (/^[+-]?(0x[0-9a-f]+|0b[01]+|0o[0-7]+)$/i.test(t)) return 'radix';
    // Base64（较宽松，放后面避免误吞）
    var cleaned = t.replace(/\s+/g, '');
    if (cleaned.length >= 8 && cleaned.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
      try { var dec = new TextDecoder('utf-8', { fatal: true }).decode(b64ToBytes(cleaned)); if (/[\x20-\x7e]/.test(dec)) return 'base64'; } catch (e) {}
    }
    return null;
  }
  function renderSmart(input, mount) {
    if (!input.trim()) { renderHome(mount); return; }
    var id = detect(input);
    if (id) {
      var t = TOOLS.find(function (x) { return x.id === id; });
      var bar = el('div', { class: 'note' }, ['识别为 ', el('b', { text: t.ico + ' ' + t.name }), '　', el('span', { class: 'muted', text: '不对？上方点其它工具' })]);
      mount.appendChild(bar);
      t.run(input, mount);
    } else {
      mount.appendChild(el('div', { class: 'note' }, '未自动识别类型，常见用途：'));
      var chips = el('div', { class: 'chiprow' });
      [['# 哈希', 'hash'], ['Aa 命名风格', 'case'], ['⇄ Base64', 'base64'], ['\\u 转义', 'escape']].forEach(function (c) {
        var chip = el('div', { class: 'chip', text: c[0] });
        chip.addEventListener('click', function () { setActive(c[1]); });
        chips.appendChild(chip);
      });
      mount.appendChild(chips);
      renderHash(input, mount);
    }
  }

  /* ───────────── 工具注册表 ───────────── */
  var TOOLS = [
    { id: 'smart', name: '自动识别', ico: '🧠', hint: '粘什么自动判别', noInput: false, run: renderSmart },
    { id: 'json', name: 'JSON', ico: '{}', hint: '美化 / 压缩 / 排序 / 校验', run: renderJSON },
    { id: 'jwt', name: 'JWT', ico: '🔑', hint: '解码 Header 与 Payload', run: renderJWT },
    { id: 'base64', name: 'Base64', ico: '⇄', hint: '文本 ↔ Base64', run: renderBase64 },
    { id: 'url', name: 'URL', ico: '%', hint: '编解码 + 参数拆解', run: renderURL },
    { id: 'timestamp', name: '时间戳', ico: '⏱', hint: 'Unix ↔ 日期', run: renderTimestamp },
    { id: 'hash', name: '哈希', ico: '#', hint: 'MD5 / SHA 摘要', run: renderHash },
    { id: 'uuid', name: 'UUID', ico: '⚄', hint: 'UUID / 随机 / 密码', noInput: true, run: renderUUID },
    { id: 'radix', name: '进制', ico: '01', hint: '十/十六/二/八 进制', run: renderRadix },
    { id: 'color', name: '颜色', ico: '🎨', hint: 'hex / rgb / hsl 互转', run: renderColor },
    { id: 'case', name: '命名', ico: 'Aa', hint: 'camel / snake / kebab…', run: renderCase },
    { id: 'escape', name: '转义', ico: '\\u', hint: 'Unicode / HTML / JSON', run: renderEscape },
    { id: 'cron', name: 'Cron', ico: '📅', hint: '表达式 → 人话', run: renderCron }
  ];

  /* ───────────── 控制器 ───────────── */
  var activeId = 'smart';
  var input = '';
  var tabsEl, outputEl, inbarEl, inputEditor, inputClear, statusEl;
  // 容器状态（宿主 container.change 下发）：panel=嵌在面板（输入走原生搜索框，输入区隐藏），
  // window=独立窗口（没有搜索栏，亮出自带输入区承接输入/修改）
  var container = 'panel';

  function renderTool(id, inp, mount, opts) {
    mount.innerHTML = '';
    primaryCopy = null; // 每次渲染重置「回车复制」目标（首个可复制项 / 工具显式指定）
    setStatus(null);    // 底部状态栏同步重置：当前工具有状态再填（如 JSON 校验摘要）
    var t = TOOLS.find(function (x) { return x.id === id; });
    try { t.run(t.noInput ? '' : inp, mount, opts); }
    catch (e) { mount.appendChild(errbox('工具出错', String(e && e.message || e))); }
  }

  /// 底部状态栏：传节点数组填充并显示，传 null 隐藏（输出区滚动时它常驻底部）
  function setStatus(kids) {
    if (!statusEl) return;
    statusEl.innerHTML = '';
    if (!kids || !kids.length) { statusEl.hidden = true; return; }
    kids.forEach(function (k) {
      statusEl.appendChild(typeof k === 'string' ? document.createTextNode(k) : k);
    });
    statusEl.hidden = false;
  }
  function rerender() { renderTool(activeId, input.trim(), outputEl); }

  function markTabs() {
    [].forEach.call(tabsEl.children, function (c) { c.classList.toggle('active', c.dataset.id === activeId); });
    var act = tabsEl.querySelector('.tab.active');
    if (act) act.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }
  function setActive(id) { activeId = id; markTabs(); rerender(); }

  // 触发关键词 → 工具 id（输入 json/jwt/base64… 直接落到对应工具）
  var KEYWORD_TOOL = {
    json: 'json', jwt: 'jwt', base64: 'base64', b64: 'base64',
    url: 'url', urlencode: 'url',
    time: 'timestamp', timestamp: 'timestamp', ts: 'timestamp', '时间戳': 'timestamp',
    hash: 'hash', md5: 'hash', sha: 'hash', sha256: 'hash', '哈希': 'hash',
    uuid: 'uuid', guid: 'uuid',
    hex: 'radix', radix: 'radix', '进制': 'radix',
    color: 'color', rgb: 'color', hsl: 'color', '颜色': 'color',
    'case': 'case', '命名': 'case',
    escape: 'escape', unicode: 'escape', '转义': 'escape',
    cron: 'cron'
  };
  var GENERAL = { dev: 1, gj: 1, tools: 1, '工具': 1 }; // 身份关键词：进入后停默认，不当内容
  // 进入会话时框架会先发 activate（带触发文本）、紧接一条 searchBar.change("")。
  // 若 activate 已据触发文本填了输入（关键词残余 / 粘进来的内容），就吞掉那条清空，避免被覆盖。
  var skipNextClear = false;
  function handleActivate(payload) {
    var launch = (payload && payload.query || '').trim();
    if (!launch) return;
    var tok = launch.split(/\s+/)[0].toLowerCase();
    var toolId = KEYWORD_TOOL[tok];
    if (toolId) { // 关键词触发：直达对应工具，残余文本当输入
      activeId = toolId; markTabs();
      var rest = launch.slice(tok.length).trim();
      if (rest) { input = rest; reflectInbar(); skipNextClear = true; }
      rerender();
      return;
    }
    if (GENERAL[tok] && launch === tok) return; // 纯身份关键词：停在默认（自动识别首页）
    // 其余 = 匹配到的内容（粘进来的 JSON 等）：载入并自动识别落到对应工具
    var d = detect(launch);
    if (d || launch.length >= 12) {
      input = launch; reflectInbar(); skipNextClear = true;
      activeId = d || 'smart'; markTabs(); rerender();
    }
  }
  function setInputExternal(v) { // 工具内部回填（如时间戳「用现在」）
    input = v; reflectInbar(); rerender();
    if (halo && halo.searchBar) halo.searchBar.setValue(v);
  }
  // 输入区随内容自动增高（到 max-height 后内部滚动）；✕ 仅在有内容时出现
  function autosizeInbar() {
    inputEditor.style.height = 'auto';
    inputEditor.style.height = Math.min(inputEditor.scrollHeight + 2, 180) + 'px';
    inputClear.hidden = !inputEditor.value;
  }
  // 独立窗口的输入区与 input 状态同步（面板内输入区隐藏，无需回显）
  function reflectInbar() {
    if (!inputEditor || container !== 'window') return;
    if (inputEditor.value !== input) inputEditor.value = input;
    autosizeInbar();
  }
  function applyContainer(c) {
    container = c === 'window' ? 'window' : 'panel';
    if (!inbarEl) return;
    inbarEl.hidden = container !== 'window';
    if (container === 'window') {
      reflectInbar(); // 脱窗瞬间把当前内容带进输入区，可继续编辑
      setTimeout(function () { inputEditor.focus(); }, 0); // 出现即聚焦，开窗就能打字
    }
  }

  function buildTabs() {
    TOOLS.forEach(function (t) {
      var tab = el('button', { class: 'tab' + (t.id === activeId ? ' active' : '') }, [
        el('span', { class: 'tab-ico', text: t.ico }), document.createTextNode(t.name)
      ]);
      tab.dataset.id = t.id;
      tab.addEventListener('click', function () { setActive(t.id); });
      tabsEl.appendChild(tab);
    });
  }

  function init() {
    tabsEl = document.getElementById('tabs');
    outputEl = document.getElementById('output');
    inbarEl = document.getElementById('inbar');
    inputEditor = document.getElementById('inputEditor');
    statusEl = document.getElementById('statusbar');
    buildTabs();
    rerender();

    inputClear = document.getElementById('inputClear');
    // 独立窗口的输入区：编辑即重渲染（面板内隐藏，输入走原生搜索框）
    inputEditor.addEventListener('input', function () {
      input = inputEditor.value;
      autosizeInbar();
      rerender();
    });
    inputClear.addEventListener('click', function () {
      input = '';
      reflectInbar();
      rerender();
      inputEditor.focus();
    });

    document.getElementById('pasteBtn').addEventListener('click', function () {
      if (!halo || !halo.clipboard) return;
      halo.clipboard.read().then(function (r) {
        input = (r && r.text) || '';
        reflectInbar();
        rerender();
      });
    });

    if (halo && halo.searchBar) {
      halo.searchBar.onChange(function (q) {
        if (skipNextClear && !(q || '')) { skipNextClear = false; return; } // 吞掉 activate 后那条清空
        skipNextClear = false;
        input = q || ''; rerender();
      });
      // 回车：复制当前工具的主输出（如 JSON 格式化结果）；无主输出时回退为以该文本重渲染
      halo.searchBar.onSubmit(function (q) {
        if (primaryCopy != null) { copy(primaryCopy); return; }
        input = q || ''; rerender();
      });
    }
    if (halo && halo.on) {
      halo.on('activate', handleActivate);       // 据触发词直达对应工具
      halo.on('seed', function (p) {              // 选区/独立窗口注入文本 → 自动识别
        input = (p && p.text) || ''; reflectInbar(); skipNextClear = true; rerender();
      });
      halo.on('container.change', function (p) { // 面板 ↔ 独立窗口：控制自带输入区显隐
        applyContainer(p && p.container);
      });
      halo.on('theme.change', function () {/* CSS 变量自动生效 */ });
    }
    halo && halo.log && halo.log('dev-tools 已就绪');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
