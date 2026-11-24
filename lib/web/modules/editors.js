import {
  $, state, app, EMBED, AUTH_TOKEN, TEXT_RE, isWritableFile, h, append, frag, clear, captureScroll, restoreScroll, bytes, fmtTime, ruleCountText, toast, readErrorText, anyPending, setPending, syncActionButtons, pendingLine, setViewBusy, beginViewWork, viewWorkCurrent, endViewWork, viewActions, viewState, projectErrorView, focusables, activeDialog, trapDialogFocus, markDirty, guardDirty, api, errorText, problemRows, busy, showError, openModal, closeModal
} from './core.js';
import { renderHostStylesView, renderSbkConfigView } from './host-styles.js';

// ---------- persona / beginning ----------
function parsePersonaOutline(text) {
  const items = [];
  const stack = [];
  const lines = String(text || '').split(/\r?\n/);
  let offset = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const m = /^\s*<([^<>]+)>\s*$/.exec(line);
    if (m) {
      const body = m[1].trim();
      if (body && !body.startsWith('!') && !body.startsWith('?')) {
        if (body.startsWith('/')) {
          stack.pop();
        } else if (!body.endsWith('/')) {
          const depth = stack.length;
          const namedMatch = /^([^\s=]+)\s+[\u4e00-\u9fa5A-Za-z0-9_-]+[：:=]\s*(.+)$/.exec(body);
          const tag = namedMatch ? namedMatch[1] : body;
          const sub = namedMatch ? namedMatch[2].trim() : '';
          if (depth <= 1) {
            items.push({ label: sub ? (tag + ' · ' + sub) : tag, line: i + 1, offset, depth });
          }
          stack.push(tag);
        }
      }
    }
    offset += line.length + 1;
  }
  return items;
}

function renderTextEditor(kind) {
  const isPersona = kind === 'persona';
  const path = isPersona ? 'src/persona.txt' : 'src/beginning.txt';
  const limit = isPersona ? 10000 : 4000;
  const text = state.summary[kind] || '';
  const view = clear($('#view'));
  const counter = h('span', { class: 'count' });
  const minBadge = !isPersona ? h('span', { class: 'pill' }) : null;
  const ta = h('textarea', {
    class: 'big-text',
    spellcheck: 'false',
    value: text,
    placeholder: isPersona ? '在此编写角色人设（推荐使用 <世界观>、<角色设定 名字：…> 等成对标签结构）…' : '在此编写角色第一句话 / 开场白（公开发布需 ≥200 字符）…'
  });
  const outlineHost = isPersona ? h('div', { class: 'outline-list', dataset: { scrollKey: 'persona-outline' } }) : null;

  const jumpToOffset = (offset, lineNo) => {
    ta.focus();
    ta.setSelectionRange(offset, offset);
    const totalLines = Math.max(1, ta.value.split('\n').length);
    const ratio = Math.max(0, (lineNo - 3) / totalLines);
    ta.scrollTop = Math.round(ta.scrollHeight * ratio);
  };

  const updateMeta = () => {
    const val = ta.value;
    const n = val.length;
    counter.textContent = n.toLocaleString() + ' / ' + limit.toLocaleString() + ' 字符';
    counter.className = 'count' + (n > limit ? ' over' : (!isPersona && n < 200 ? ' warn' : ''));
    if (minBadge) {
      minBadge.className = 'pill ' + (n >= 200 ? 'ok' : 'warn');
      minBadge.textContent = n >= 200 ? '已达公开下限 (≥200)' : ('距公开下限还差 ' + (200 - n) + ' 字');
    }
    if (outlineHost) {
      clear(outlineHost);
      const outline = parsePersonaOutline(val);
      if (!outline.length) {
        outlineHost.appendChild(h('div', { class: 'hint' }, '未检测到 <标签> 章节'));
      } else {
        for (const item of outline) {
          outlineHost.appendChild(h('button', {
            type: 'button',
            class: 'outline-item' + (item.depth > 0 ? ' sub' : ''),
            title: '跳转到第 ' + item.line + ' 行',
            onclick: () => jumpToOffset(item.offset, item.line)
          },
            h('span', { class: 'outline-label' }, item.label),
            h('span', { class: 'outline-line' }, 'L' + item.line)
          ));
        }
      }
    }
  };

  ta.addEventListener('input', () => { markDirty(); state.fileDirty = true; updateMeta(); });
  const save = h('button', { class: 'primary small', type: 'button', onclick: () => saveText(kind, ta, save) }, '保存');
  const widthBtn = h('button', {
    class: 'small ghost',
    type: 'button',
    onclick: () => {
      state.personaWide = !state.personaWide;
      wrap.className = state.personaWide ? 'page-wide' : (isPersona ? 'page-wrap' : 'page-narrow');
      widthBtn.textContent = state.personaWide ? '适中列宽' : '全宽模式';
    }
  }, state.personaWide ? '适中列宽' : '全宽模式');

  state.saveAction = () => saveText(kind, ta, save);
  state.fileDirty = false;
  updateMeta();

  const wrap = h('div', { class: state.personaWide ? 'page-wide' : (isPersona ? 'page-wrap' : 'page-narrow') });
  const editorCol = h('div', { class: 'writing-main' },
    h('div', { class: 'editor-head' },
      h('h2', {}, isPersona ? '人设' : '开场白（第一句话）'),
      h('span', { class: 'path' }, path),
      minBadge,
      h('div', { class: 'spacer' }),
      counter,
      widthBtn,
      save
    ),
    ta
  );

  if (isPersona) {
    const side = h('aside', { class: 'outline-nav' },
      h('div', { class: 'outline-head' }, '章节大纲'),
      outlineHost
    );
    wrap.appendChild(h('div', { class: 'writing-layout' }, side, editorCol));
  } else {
    wrap.appendChild(editorCol);
  }
  view.appendChild(wrap);
  ta.setSelectionRange(0, 0);
  ta.scrollTop = 0;
}
async function saveText(kind, ta, btn) {
  const path = kind === 'persona' ? 'src/persona.txt' : 'src/beginning.txt';
  busy(btn, true, '保存中…');
  try {
    await api('/mmd/api/project/' + state.slug + '/file', { method: 'POST', body: { path, content: ta.value } });
    state.summary[kind] = ta.value; markDirty(false); state.fileDirty = false;
    toast('已保存 ' + path);
  } catch (e) { toast(e.message, true); showError('保存失败', e.message); }
  finally { busy(btn, false); }
}

// ---------- worldbook ----------
async function renderWorldbookTab() {
  if (state.wb) {
    renderWorldbook($('#view'));
    return;
  }
  const seq = beginViewWork();
  viewState('loading', '正在读取世界书…');
  try {
    const f = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/file?path=' + encodeURIComponent('src/worldbook.json'));
    if (!viewWorkCurrent(seq)) return;
    const data = JSON.parse(f.content);
    state.wb = data;
    state.wbEntries = Object.entries(data.entries || {});
    state.wbKey = state.wbEntries.length ? state.wbEntries[0][0] : null;
    renderWorldbook($('#view'), { preserveScroll: false });
  } catch (e) {
    if (!viewWorkCurrent(seq)) return;
    viewState('error', '读取世界书失败', readErrorText(e), [
      { label: '重试', class: 'primary small', onClick: () => { state.wb = null; state.wbEntries = null; state.wbKey = null; renderWorldbookTab(); } },
      { label: '返回概览', class: 'ghost small', onClick: () => app.switchTab('overview', true) }
    ]);
  } finally { endViewWork(seq); }
}
function parseWbKeywordArray(raw) {
  if (Array.isArray(raw)) return raw.map((x) => String(x || '').trim()).filter(Boolean);
  const s = String(raw ?? '[]').trim();
  if (!s) return [];
  try {
    const parsed = JSON.parse(s);
    if (Array.isArray(parsed)) return parsed.map((x) => String(x || '').trim()).filter(Boolean);
  } catch {}
  return s.split(/[,，]/).map((x) => x.trim()).filter(Boolean);
}

function wbKeywordChipEditor(entry, fieldKey, placeholder) {
  const host = h('div', { class: 'kw-box' });
  const draw = () => {
    clear(host);
    const list = parseWbKeywordArray(entry[fieldKey]);
    const commit = (next) => {
      entry[fieldKey] = JSON.stringify(next);
      markDirty(); state.wbDirty = true;
      draw();
    };
    list.forEach((word, idx) => {
      host.appendChild(h('span', { class: 'chip on' }, word, h('button', {
        type: 'button',
        title: '移除关键词',
        onclick: () => commit(list.filter((_, i) => i !== idx))
      }, '×')));
    });
    const inp = h('input', {
      class: 'kw-input',
      placeholder: list.length ? '继续添加…' : placeholder
    });
    const addFromInput = () => {
      const parts = inp.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      if (!parts.length) return;
      const next = list.slice();
      for (const p of parts) if (!next.includes(p)) next.push(p);
      inp.value = '';
      commit(next);
    };
    inp.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ',') {
        ev.preventDefault();
        addFromInput();
      } else if (ev.key === 'Backspace' && !inp.value && list.length) {
        commit(list.slice(0, -1));
      }
    });
    inp.addEventListener('blur', addFromInput);
    host.appendChild(inp);
  };
  draw();
  return host;
}

function getWbEntry() { return (state.wbEntries || []).find(([k]) => k === state.wbKey)?.[1] || null; }
function renderWorldbook(view, opts = {}) {
  const scroll = opts.preserveScroll === false ? null : captureScroll(view);
  clear(view);
  const entries = state.wbEntries || [];
  const list = h('div', { class: 'wb-list', dataset: { scrollKey: 'wb-list' } });
  const counts = { all: entries.length, constant: 0, keyword: 0, disabled: 0 };
  let constantChars = 0;
  for (const [, e] of entries) {
    if (e.disable) counts.disabled += 1;
    else if (e.constant) { counts.constant += 1; constantChars += (e.content || '').length; }
    else counts.keyword += 1;
  }

  const right = h('div', { class: 'card' });
  const addBtn = h('button', { class: 'small', type: 'button', onclick: () => addWorldbookEntry(view) }, '+ 新建');
  const saveBtn = h('button', { class: 'small primary', type: 'button', onclick: (e) => saveWorldbook(e.currentTarget) }, '保存世界书');
  state.saveAction = () => saveWorldbook(saveBtn);

  const drawDetail = () => {
    const viewTop = view ? view.scrollTop : 0;
    clear(right);
    const sel = getWbEntry();
    if (!sel) right.appendChild(h('div', { class: 'empty-card' }, '从左侧选择或新建一条世界书条目。'));
    else right.appendChild(worldbookForm(sel, view, saveBtn));
    if (view) view.scrollTop = viewTop;
  };

  const renderList = () => {
    const prevTop = list.scrollTop;
    clear(list);
    const q = (state.wbQuery || '').trim().toLowerCase();
    const mode = state.wbFilter || 'all';
    for (const [key, e] of entries) {
      if (mode === 'constant' && (e.disable || !e.constant)) continue;
      if (mode === 'keyword' && (e.disable || e.constant)) continue;
      if (mode === 'disabled' && !e.disable) continue;
      const title = e.comment || ('条目 ' + key);
      if (q && !(title + ' ' + (e.content || '') + ' ' + (e.key || '')).toLowerCase().includes(q)) continue;
      const dotCls = e.disable ? 'wb-dot off' : (e.constant ? 'wb-dot const' : 'wb-dot kw');
      const dotTitle = e.disable ? '已停用' : (e.constant ? '蓝灯常驻' : '绿灯关键词触发');
      list.appendChild(h('button', {
        type: 'button',
        class: 'list-item' + (key === state.wbKey ? ' active' : ''),
        onclick: () => {
          state.wbKey = key;
          renderList();
          drawDetail();
        }
      },
        h('span', { class: dotCls, title: dotTitle }),
        h('span', { class: 'nm' }, title),
        h('span', { class: 'meta' }, (e.content || '').length + ' 字')
      ));
    }
    if (!list.firstChild) list.appendChild(h('div', { class: 'hint', style: { padding: '16px', textAlign: 'center' } }, '没有匹配的条目'));
    list.scrollTop = prevTop;
  };

  const search = h('input', { type: 'search', placeholder: '搜索标题 / 关键词 / 正文…', value: state.wbQuery || '' });
  search.addEventListener('input', () => { state.wbQuery = search.value; renderList(); });
  const filterBar = h('div', { class: 'subtabs wb-filters' });
  const filterDefs = [['all', '全部 (' + counts.all + ')'], ['constant', '常驻 (' + counts.constant + ')'], ['keyword', '关键词 (' + counts.keyword + ')'], ['disabled', '停用 (' + counts.disabled + ')']];
  for (const [k, label] of filterDefs) {
    if (k === 'disabled' && counts.disabled === 0 && state.wbFilter !== 'disabled') continue;
    filterBar.appendChild(h('button', {
      type: 'button',
      class: (state.wbFilter || 'all') === k ? 'active' : '',
      onclick: () => { state.wbFilter = k; renderWorldbook(view); }
    }, label));
  }

  const left = h('div', { class: 'card wb-sidebar' },
    h('div', { class: 'row', style: { gap: '8px', marginBottom: '8px' } }, search, addBtn),
    filterBar,
    list
  );
  renderList();
  drawDetail();

  const wrap = h('div', { class: 'page-wide' },
    h('div', { class: 'row', style: { marginBottom: '14px' } },
      h('div', { class: 'hint' }, '共 ' + entries.length + ' 条 · 常驻蓝灯 ' + counts.constant + ' 条（合计 ' + constantChars.toLocaleString() + ' 字，计入公开固定传输）'),
      h('div', { class: 'spacer' }),
      saveBtn
    ),
    h('div', { class: 'split wide' }, left, right)
  );
  view.appendChild(wrap);
  restoreScroll(scroll, view);
}
function worldbookForm(e, view, saveBtn) {
  const form = h('div', { class: 'form' });
  const titleCounter = h('span', { class: 'count' }, (e.comment || '').length + ' / 20');
  const comment = h('input', { value: e.comment || '', maxlength: '20', placeholder: '如：角色：哆来咪 / 地点：梦境回廊' });
  comment.addEventListener('input', () => {
    e.comment = comment.value;
    titleCounter.textContent = comment.value.length + ' / 20';
    markDirty(); state.wbDirty = true;
  });

  const currentMode = e.disable ? 'disabled' : (e.constant ? 'constant' : 'keyword');
  const setMode = (m) => {
    if (m === 'disabled') { e.disable = true; }
    else if (m === 'constant') { e.disable = false; e.constant = true; }
    else { e.disable = false; e.constant = false; }
    markDirty(); state.wbDirty = true;
    renderWorldbook(view);
  };
  const modeSeg = h('div', { class: 'subtabs' },
    h('button', { type: 'button', class: currentMode === 'constant' ? 'active' : '', onclick: () => setMode('constant') }, '● 常驻蓝灯'),
    h('button', { type: 'button', class: currentMode === 'keyword' ? 'active' : '', onclick: () => setMode('keyword') }, '● 关键词绿灯'),
    h('button', { type: 'button', class: currentMode === 'disabled' ? 'active' : '', onclick: () => setMode('disabled') }, '停用')
  );

  form.appendChild(h('div', { class: 'wb-head-grid' },
    h('div', { class: 'field' },
      h('div', { class: 'row', style: { marginBottom: '5px' } }, h('label', { style: { margin: '0' } }, '条目标题'), h('div', { class: 'spacer' }), titleCounter),
      comment
    ),
    h('div', { class: 'field' },
      h('label', {}, '触发模式'),
      modeSeg
    )
  ));

  if (!e.constant) {
    form.appendChild(h('div', { class: 'f2' },
      h('div', { class: 'field' },
        h('label', {}, '主关键词（回车或逗号添加）'),
        wbKeywordChipEditor(e, 'key', '输入触发词回车，如 哆来咪…')
      ),
      h('div', { class: 'field' },
        h('label', {}, '次关键词（可选，与主词组合过滤）'),
        wbKeywordChipEditor(e, 'keysecondary', '无次关键词可留空…')
      )
    ));
  }

  const contentCounter = h('span', { class: 'count' + ((e.content || '').length > 3000 ? ' over' : '') }, ((e.content || '').length).toLocaleString() + ' / 3,000 字符');
  const content = h('textarea', { class: 'tall', value: e.content || '', spellcheck: 'false', placeholder: '输入世界书设定正文（建议用一对同名标签包裹，如 <世界观>…</世界观>，单条上限 3000 字）…' });
  content.addEventListener('input', () => {
    e.content = content.value;
    const len = content.value.length;
    contentCounter.textContent = len.toLocaleString() + ' / 3,000 字符';
    contentCounter.className = 'count' + (len > 3000 ? ' over' : '');
    markDirty(); state.wbDirty = true;
  });
  form.appendChild(h('div', { class: 'field' },
    h('div', { class: 'row', style: { marginBottom: '5px' } }, h('label', { style: { margin: '0' } }, '设定正文'), h('div', { class: 'spacer' }), contentCounter),
    content
  ));

  const posLabels = { 0: '0 角色定义前', 1: '1 角色定义后', 2: '2 ↑AT', 3: '3 ↓AT', 4: '4 指定深度 (at_depth)', 5: '5 ↑EM', 6: '6 ↓EM' };
  const roleLabels = { 0: '0 System', 1: '1 User', 2: '2 Assistant' };
  const advSummaryText = () => '高级注入参数 · 位置: ' + (posLabels[e.position] || e.position) + (Number(e.position) === 4 ? (' (深度 ' + (e.depth ?? 4) + ')') : '') + ' · 权重: ' + (e.order ?? 100) + ' · 概率: ' + (e.probability ?? '100.00') + '%';
  const advSummaryEl = h('summary', {}, advSummaryText());
  const num = (v, fn) => {
    const i = h('input', { type: 'number', value: v ?? 0 });
    i.addEventListener('input', () => { fn(Number(i.value) || 0); advSummaryEl.textContent = advSummaryText(); markDirty(); state.wbDirty = true; });
    return i;
  };
  const posSelect = h('select', {
    onchange: (ev) => { e.position = Number(ev.target.value); advSummaryEl.textContent = advSummaryText(); markDirty(); state.wbDirty = true; }
  }, Object.entries(posLabels).map(([k, label]) => h('option', { value: k, selected: Number(e.position ?? 4) === Number(k) }, label)));
  const roleSelect = h('select', {
    onchange: (ev) => { e.role = Number(ev.target.value); markDirty(); state.wbDirty = true; }
  }, Object.entries(roleLabels).map(([k, label]) => h('option', { value: k, selected: Number(e.role ?? 0) === Number(k) }, label)));

  const advDetails = h('details', {
    class: 'adv-details',
    open: !!state.wbAdvOpen,
    ontoggle: (ev) => { state.wbAdvOpen = ev.currentTarget.open; }
  },
    advSummaryEl,
    h('div', { class: 'adv-grid' },
      h('div', { class: 'field' }, h('label', {}, '注入位置 position'), posSelect),
      h('div', { class: 'field' }, h('label', {}, '对话深度 depth'), num(e.depth ?? 4, (v) => e.depth = v)),
      h('div', { class: 'field' }, h('label', {}, '顺序权重 order'), num(e.order ?? 100, (v) => e.order = v)),
      h('div', { class: 'field' }, h('label', {}, '注入角色 role'), roleSelect),
      h('div', { class: 'field' }, h('label', {}, '触发概率 %'), h('input', {
        value: e.probability ?? '100.00',
        oninput: (ev) => { e.probability = ev.target.value; advSummaryEl.textContent = advSummaryText(); markDirty(); state.wbDirty = true; }
      })),
      h('div', { class: 'field' }, h('label', {}, '条目 UID'), h('input', { value: e.uid ?? '', disabled: true }))
    )
  );
  form.appendChild(advDetails);

  form.appendChild(h('div', { class: 'row', style: { marginTop: '4px' } },
    h('button', { class: 'danger small', type: 'button', onclick: () => deleteWorldbookEntry(view) }, '删除此条目'),
    h('div', { class: 'spacer' }),
    e.constant ? h('span', { class: 'hint' }, '蓝灯条目每轮固定传输，无需填写关键词') : null
  ));
  return form;
}
function addWorldbookEntry(view) {
  const uids = (state.wbEntries || []).map(([, e]) => Number(e.uid) || 0);
  const next = (uids.length ? Math.max(...uids) : -1) + 1;
  const entry = { comment: '新条目', disable: false, constant: false, position: 4, role: 0, depth: 4, order: 100, probability: '100.00', key: '[]', keysecondary: '[]', content: '', uid: next };
  const key = String(next);
  state.wbEntries.push([key, entry]); state.wbKey = key; markDirty(); state.wbDirty = true;
  renderWorldbook(view);
  const active = view.querySelector('.wb-list .list-item.active');
  if (active) active.scrollIntoView({ block: 'nearest' });
  toast('已新增条目，记得保存');
}
function deleteWorldbookEntry(view) {
  if (!state.wbKey) return;
  if (!confirm('删除条目「' + (getWbEntry()?.comment || state.wbKey) + '」？')) return;
  const idx = state.wbEntries.findIndex(([k]) => k === state.wbKey);
  state.wbEntries = state.wbEntries.filter(([k]) => k !== state.wbKey);
  state.wbKey = state.wbEntries.length ? state.wbEntries[Math.min(Math.max(0, idx), state.wbEntries.length - 1)][0] : null;
  markDirty(); state.wbDirty = true; renderWorldbook(view);
}
async function saveWorldbook(btn) {
  for (const [k, e] of state.wbEntries) {
    for (const f of ['key', 'keysecondary']) {
      try { const v = JSON.parse(e[f] || '[]'); if (!Array.isArray(v)) throw new Error('不是数组'); }
      catch { toast('条目 ' + k + ' 的 ' + f + ' 不是合法 JSON 数组', true); return; }
    }
  }
  busy(btn, true, '保存中…');
  try {
    const worldbook = { ...state.wb, entries: Object.fromEntries(state.wbEntries) };
    await api('/mmd/api/project/' + state.slug + '/worldbook', { method: 'POST', body: { worldbook } });
    state.wb = worldbook; state.wbDirty = false; markDirty(false);
    state.summary.worldbook.count = state.wbEntries.length;
    toast('世界书已保存');
    renderWorldbook($('#view'));
  } catch (e) { toast(e.message, true); showError('保存世界书失败', e.message); }
  finally { busy(btn, false); }
}


// ---------- files ----------
function findFirstTextNode(nodes, whitelistOnly = false) {
  for (const n of nodes || []) {
    if (n.type === 'dir') {
      const hit = findFirstTextNode(n.children || [], whitelistOnly);
      if (hit) return hit;
    } else if (TEXT_RE.test(n.name) && (!whitelistOnly || isWritableFile(n.path))) {
      return n;
    }
  }
  return null;
}

async function renderFilesTab() {
  if (state.tree && state.filePath) {
    renderFiles($('#view'));
    return;
  }
  const seq = beginViewWork();
  viewState('loading', '正在读取文件树…');
  try {
    if (!state.tree) {
      const data = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/tree?path=');
      if (!viewWorkCurrent(seq)) return;
      state.tree = data.tree;
    }
    if (!state.filePath) {
      const first = findFirstTextNode(state.tree, true) || findFirstTextNode(state.tree, false);
      if (first) {
        const f = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/file?path=' + encodeURIComponent(first.path));
        if (!viewWorkCurrent(seq)) return;
        state.filePath = first.path;
        state.fileText = f.content;
        state.fileDirty = false;
      }
    }
    if (!viewWorkCurrent(seq)) return;
    renderFiles($('#view'), { preserveScroll: false });
  } catch (e) {
    if (!viewWorkCurrent(seq)) return;
    viewState('error', '读取文件树失败', readErrorText(e), [
      { label: '重试', class: 'primary small', onClick: () => { state.tree = null; renderFilesTab(); } },
      { label: '返回概览', class: 'ghost small', onClick: () => app.switchTab('overview', true) }
    ]);
  } finally { endViewWork(seq); }
}
function renderFiles(view, opts = {}) {
  const scroll = opts.preserveScroll === false ? null : captureScroll(view);
  clear(view);
  const left = h('div', { class: 'card wb-sidebar' });
  const filterBtn = h('button', {
    type: 'button',
    class: 'small ' + (state.filesWhitelistOnly ? 'accent' : 'ghost'),
    onclick: () => { state.filesWhitelistOnly = !state.filesWhitelistOnly; renderFiles(view); }
  }, state.filesWhitelistOnly ? '仅可写文件' : '全部文件');
  left.appendChild(h('div', { class: 'row', style: { marginBottom: '10px' } },
    h('h3', { style: { margin: '0' } }, '项目文件'),
    h('div', { class: 'spacer' }),
    filterBtn,
    h('button', { class: 'small ghost', type: 'button', onclick: async () => { state.tree = null; state.files = null; await renderFilesTab(); } }, '刷新')
  ));
  const treeHost = h('div', { class: 'tree', dataset: { scrollKey: 'files-tree' } });
  const hasVisibleDescendant = (node) => {
    if (node.type !== 'dir') return !state.filesWhitelistOnly || isWritableFile(node.path);
    return (node.children || []).some(hasVisibleDescendant);
  };
  const collapsedSet = state.filesCollapsedDirs instanceof Set ? state.filesCollapsedDirs : (state.filesCollapsedDirs = new Set());
  const drawTree = (nodes, host, depth = 0) => {
    for (const n of nodes || []) {
      if (!hasVisibleDescendant(n)) continue;
      if (n.type === 'dir') {
        const dirKey = n.path || n.name;
        const isCollapsed = collapsedSet.has(dirKey);
        const kids = h('div', { class: 'children', style: isCollapsed ? { display: 'none' } : null });
        const icon = h('span', { class: 'ic', 'aria-hidden': 'true' }, isCollapsed ? '▸' : '▾');
        const node = h('div', { class: 'node', role: 'button', tabindex: '0', 'aria-expanded': isCollapsed ? 'false' : 'true' },
          icon, h('span', {}, n.name)
        );
        const toggle = () => {
          const nextHidden = kids.style.display !== 'none';
          kids.style.display = nextHidden ? 'none' : '';
          node.setAttribute('aria-expanded', nextHidden ? 'false' : 'true');
          icon.textContent = nextHidden ? '▸' : '▾';
          if (nextHidden) collapsedSet.add(dirKey);
          else collapsedSet.delete(dirKey);
        };
        node.addEventListener('click', toggle);
        node.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(); }
        });
        host.appendChild(node); host.appendChild(kids); drawTree(n.children || [], kids, depth + 1);
      } else {
        const active = state.filePath === n.path;
        const writable = isWritableFile(n.path);
        const node = h('div', {
          class: 'node' + (active ? ' active' : ''),
          role: 'button',
          tabindex: '0',
          title: n.path + (writable ? '（可编辑）' : '（只读）'),
          onclick: () => openFile(n)
        },
          h('span', { class: 'ic', 'aria-hidden': 'true', style: { color: writable ? 'var(--ok)' : 'var(--dim)' } }, writable ? '●' : '·'),
          h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, n.name),
          h('span', { class: 'dim', style: { marginLeft: 'auto', fontSize: '10px', flex: 'none' } }, bytes(n.bytes))
        );
        node.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openFile(n); }
        });
        host.appendChild(node);
      }
    }
  };
  drawTree(state.tree, treeHost);
  left.appendChild(treeHost);
  const right = h('div', { class: 'card' });
  if (!state.filePath) {
    right.appendChild(h('div', { class: 'empty-card' }, '从左侧选择文本文件查看或编辑。'));
  } else {
    const ok = isWritableFile(state.filePath);
    const pathLabel = h('span', { class: 'path mono' }, state.filePath);
    const save = h('button', { class: 'primary small', type: 'button', disabled: !ok, onclick: () => saveFile(save) }, ok ? '保存文件' : '只读文件');
    const ta = h('textarea', { class: 'code', spellcheck: 'false', readOnly: !ok, value: state.fileText ?? '' });
    ta.addEventListener('input', () => { state.fileText = ta.value; state.fileDirty = true; markDirty(); });
    right.appendChild(h('div', { class: 'editor-head' },
      pathLabel,
      h('span', { class: 'pill ' + (ok ? 'ok' : 'muted') }, ok ? '可写白名单' : '只读'),
      h('div', { class: 'spacer' }),
      h('span', { class: 'count' }, ((state.fileText || '').length).toLocaleString() + ' 字符'),
      save
    ));
    right.appendChild(ta);
    state.saveAction = ok ? () => saveFile(save) : null;
  }
  view.appendChild(h('div', { class: 'page-wide split wide' }, left, right));
  restoreScroll(scroll, view);
}
async function openFile(n) {
  if (!TEXT_RE.test(n.name)) { toast('二进制/媒体文件请到资产页查看', true); return; }
  if (n.bytes > 3 * 1024 * 1024) { toast('文件超过 3MB，工作台不打开', true); return; }
  if (state.fileDirty && !window.confirm('当前文件有未保存修改，确定切换？')) return;
  const seq = state.viewSeq;
  const slug = state.slug;
  const token = ++state.fileToken;
  try {
    const f = await api('/mmd/api/project/' + encodeURIComponent(slug) + '/file?path=' + encodeURIComponent(n.path));
    if (token !== state.fileToken || seq !== state.viewSeq || slug !== state.slug || state.tab !== 'files') return;
    state.filePath = n.path; state.fileText = f.content; state.fileDirty = false; markDirty(false);
    renderFiles($('#view'));
  } catch (e) {
    if (token !== state.fileToken || seq !== state.viewSeq || slug !== state.slug) return;
    toast(e.message, true);
  }
}
async function saveFile(btn) {
  if (!state.filePath) return;
  const view = $('#view');
  const scroll = captureScroll(view);
  const prevTa = view ? view.querySelector('textarea.code') : null;
  const taTop = prevTa ? prevTa.scrollTop : 0;
  busy(btn, true, '保存中…');
  try {
    await api('/mmd/api/project/' + state.slug + '/file', { method: 'POST', body: { path: state.filePath, content: state.fileText ?? '' } });
    markDirty(false); state.fileDirty = false; toast('已保存 ' + state.filePath);
    try {
      const data = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/tree?path=');
      state.tree = data.tree;
    } catch {}
    renderFiles($('#view'));
    restoreScroll(scroll, $('#view'));
    const nextTa = $('#view textarea.code');
    if (nextTa) nextTa.scrollTop = taTop;
  } catch (e) { toast(e.message, true); showError('保存失败', e.message); }
  finally { busy(btn, false); }
}

// ---------- rules ----------
function rulesSubHeader() {
  const section = state.rulesSection || 'scene';
  const bar = h('div', { class: 'row wrap', style: { marginBottom: '12px', gap: '10px' } },
    h('div', { class: 'subtabs', role: 'tablist', 'aria-label': '规则与宿主换肤切换' },
      h('button', {
        type: 'button',
        class: section === 'scene' ? 'active' : '',
        onclick: () => {
          if (state.rulesSection === 'scene') return;
          if (!guardDirty()) return;
          state.rulesSection = 'scene';
          const v = $('#view'); if (v) v.scrollTop = 0;
          renderRulesTab();
        }
      }, '场景规则'),
      h('button', {
        type: 'button',
        class: section === 'host-styles' ? 'active' : '',
        onclick: () => {
          if (state.rulesSection === 'host-styles') return;
          if (!guardDirty()) return;
          state.rulesSection = 'host-styles';
          const v = $('#view'); if (v) v.scrollTop = 0;
          renderRulesTab();
        }
      }, '宿主弹窗换肤 [data-host]'),
      h('button', {
        type: 'button',
        class: section === 'sbk-config' ? 'active' : '',
        onclick: () => {
          if (state.rulesSection === 'sbk-config') return;
          if (!guardDirty()) return;
          state.rulesSection = 'sbk-config';
          const v = $('#view'); if (v) v.scrollTop = 0;
          renderRulesTab();
        }
      }, 'SBK 基座配置')
    )
  );
  return h('div', { class: 'page-wide', style: { marginBottom: '0' } }, bar);
}

async function renderRulesTab() {
  if (state.rulesSection === 'host-styles') {
    await renderHostStylesView($('#view'), rulesSubHeader());
    return;
  }
  if (state.rulesSection === 'sbk-config') {
    await renderSbkConfigView($('#view'), rulesSubHeader());
    return;
  }
  const seq = beginViewWork();
  const hasCache = Array.isArray(state.rules);
  if (!hasCache) viewState('loading', '正在读取规则…');
  try {
    const data = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/rules');
    if (!viewWorkCurrent(seq)) return;
    state.rules = data.rules || [];
    const targetName = (state.ruleName && state.rules.some((r) => r.scriptName === state.ruleName))
      ? state.ruleName
      : (state.rules[0] && state.rules[0].scriptName);
    if (targetName && (state.ruleName !== targetName || state.ruleText === null)) {
      const r = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/rule?name=' + encodeURIComponent(targetName));
      if (!viewWorkCurrent(seq)) return;
      state.ruleName = targetName;
      state.ruleText = r.replaceString;
      state.ruleMeta = r;
      state.ruleDirty = false;
    }
    drawRules($('#view'), { preserveScroll: hasCache });
  } catch (e) {
    if (!viewWorkCurrent(seq)) return;
    viewState('error', '读取规则失败', readErrorText(e), [
      { label: '重试', class: 'primary small', onClick: () => renderRulesTab() },
      { label: '返回概览', class: 'ghost small', onClick: () => app.switchTab('overview', true) }
    ]);
  } finally { endViewWork(seq); }
}
function drawRules(view, opts = {}) {
  const scroll = opts.preserveScroll === false ? null : captureScroll(view);
  clear(view);
  view.appendChild(rulesSubHeader());
  const rules = state.rules || [];
  if (!rules.length) {
    view.appendChild(h('div', { class: 'empty' }, '这个项目还没有场景规则。可在 src/sbk.config.json 的 sceneRules 中添加，或切换到「宿主弹窗换肤 [data-host]」配置宿主弹窗皮肤。'));
    return;
  }
  const list = h('div', { class: 'wb-list', dataset: { scrollKey: 'rules-list' } });
  const renderList = () => {
    const prevTop = list.scrollTop;
    clear(list);
    const q = (state.ruleQuery || '').trim().toLowerCase();
    const kindFilter = state.ruleFilter || 'all';
    for (const rule of rules) {
      const k = String(rule.kind || 'text').toLowerCase();
      if (kindFilter !== 'all' && !k.includes(kindFilter)) continue;
      if (q && !(String(rule.scriptName || '') + ' ' + String(rule.findRegex || '') + ' ' + String(rule.file || '')).toLowerCase().includes(q)) continue;
      list.appendChild(h('button', {
        type: 'button',
        class: 'list-item' + (rule.scriptName === state.ruleName ? ' active' : ''),
        onclick: () => selectRule(rule.scriptName)
      },
        h('span', { class: 'idx' }, String(rule.index + 1).padStart(2, '0')),
        h('span', { class: 'nm' }, rule.scriptName),
        h('span', { class: 'meta' }, rule.kind)
      ));
    }
    if (!list.firstChild) list.appendChild(h('div', { class: 'hint', style: { padding: '16px', textAlign: 'center' } }, '没有匹配的规则'));
    list.scrollTop = prevTop;
  };

  const search = h('input', {
    type: 'search',
    placeholder: '搜索规则名 / 正则 / 文件…',
    value: state.ruleQuery || '',
    oninput: (ev) => { state.ruleQuery = ev.target.value; renderList(); }
  });
  const kindSeg = h('div', { class: 'subtabs wb-filters' });
  for (const [k, label] of [['all', '全部 (' + rules.length + ')'], ['html', 'HTML'], ['css', 'CSS'], ['script', 'JS']]) {
    kindSeg.appendChild(h('button', {
      type: 'button',
      class: (state.ruleFilter || 'all') === k ? 'active' : '',
      onclick: () => { state.ruleFilter = k; drawRules(view); }
    }, label));
  }

  const left = h('div', { class: 'card wb-sidebar' },
    h('div', { style: { marginBottom: '8px' } }, search),
    kindSeg,
    list
  );
  renderList();

  const right = h('div', { class: 'card' });
  if (!state.ruleName) {
    right.appendChild(h('div', { class: 'empty-card' }, '从左侧选择一条场景规则。'));
  } else {
    const meta = state.ruleMeta || rules.find((r) => r.scriptName === state.ruleName) || {};
    const ta = h('textarea', { class: 'code', spellcheck: 'false', value: state.ruleText || '' });
    const count = h('span', { class: 'count' }, ((state.ruleText || '').length).toLocaleString() + ' / 20,000 字符');
    ta.addEventListener('input', () => {
      state.ruleText = ta.value; state.ruleDirty = true; markDirty();
      count.textContent = ta.value.length.toLocaleString() + ' / 20,000 字符';
      count.className = 'count' + (ta.value.length > 20000 ? ' over' : '');
    });
    const save = h('button', { class: 'primary small', type: 'button' }, '保存规则');
    const saveRule = async () => {
      const savedScroll = captureScroll(view);
      const taTop = ta.scrollTop;
      busy(save, true, '保存中…');
      try {
        const r = await api('/mmd/api/project/' + state.slug + '/rule', { method: 'POST', body: { name: state.ruleName, replaceString: state.ruleText } });
        state.ruleMeta = { ...meta, ...r }; state.ruleDirty = false; markDirty(false);
        toast('已保存：' + r.scriptName + ' · ' + bytes(r.bytes));
        try {
          const data = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/rules');
          state.rules = data.rules || [];
        } catch {}
        drawRules($('#view'));
        restoreScroll(savedScroll, $('#view'));
        const nextTa = $('#view textarea.code');
        if (nextTa) nextTa.scrollTop = taTop;
      } catch (e) {
        toast('保存失败：' + e.message, true);
        showError('规则未写入', e.message);
      } finally { busy(save, false); }
    };
    save.addEventListener('click', saveRule);
    state.saveAction = saveRule;

    const dynTrigger = meta.dynamicTrigger
      ? (Array.isArray(meta.dynamicTrigger) ? meta.dynamicTrigger.join(', ') : String(meta.dynamicTrigger))
      : '';
    right.appendChild(h('div', { class: 'row wrap', style: { marginBottom: '10px' } },
      h('h2', { style: { margin: '0', fontSize: '16px' } }, state.ruleName),
      h('span', { class: 'tag' }, meta.kind || 'text'),
      h('span', { class: 'tag' }, meta.source === 'file' ? '外置文件' : '内联配置'),
      h('span', { class: 'hint mono' }, meta.file || 'src/sbk.config.json'),
      dynTrigger ? h('span', { class: 'tag accent', title: '动态触发标记 dynamicTrigger' }, '触发: ' + dynTrigger) : null,
      h('div', { class: 'spacer' }),
      count,
      save
    ));
    if (meta.findRegex) {
      right.appendChild(h('div', { class: 'regex-bar' },
        h('span', { class: 'regex-label' }, '匹配正则 findRegex'),
        h('code', { class: 'regex-code' }, meta.findRegex),
        h('button', {
          type: 'button',
          class: 'small ghost',
          onclick: () => {
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(meta.findRegex).then(() => toast('已复制 findRegex'));
            }
          }
        }, '复制')
      ));
    }
    right.appendChild(ta);
  }
  view.appendChild(h('div', { class: 'page-wide split wide' }, left, right));
  restoreScroll(scroll, view);
}
async function selectRule(name) {
  if (state.ruleDirty && !window.confirm('当前规则还没保存，放弃修改？')) return;
  const seq = state.viewSeq;
  const slug = state.slug;
  try {
    const r = await api('/mmd/api/project/' + encodeURIComponent(slug) + '/rule?name=' + encodeURIComponent(name));
    if (seq !== state.viewSeq || slug !== state.slug || state.tab !== 'rules') return;
    state.ruleName = name; state.ruleText = r.replaceString; state.ruleMeta = r; state.ruleDirty = false; markDirty(false);
    drawRules($('#view'));
  } catch (e) {
    if (seq !== state.viewSeq || slug !== state.slug) return;
    toast('读取规则失败：' + e.message, true);
  }
}


export { renderTextEditor, renderWorldbookTab, renderFilesTab, renderRulesTab };
