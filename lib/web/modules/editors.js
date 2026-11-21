import {
  $, state, app, EMBED, AUTH_TOKEN, TEXT_RE, isWritableFile, h, append, frag, clear, bytes, fmtTime, ruleCountText, toast, readErrorText, anyPending, setPending, syncActionButtons, pendingLine, setViewBusy, beginViewWork, viewWorkCurrent, endViewWork, viewActions, viewState, projectErrorView, focusables, activeDialog, trapDialogFocus, markDirty, guardDirty, api, errorText, problemRows, busy, showError, openModal, closeModal
} from './core.js';

// ---------- persona / beginning ----------
function renderTextEditor(kind) {
  const isPersona = kind === 'persona';
  const path = isPersona ? 'src/persona.txt' : 'src/beginning.txt';
  const limit = isPersona ? 10000 : 4000;
  const text = state.summary[kind] || '';
  const view = clear($('#view'));
  const counter = h('span', { class: 'count' }, text.length + ' / ' + limit);
  const ta = h('textarea', { class: 'big-text', spellcheck: 'false', value: text });
  const updateCount = () => {
    const n = ta.value.length;
    counter.textContent = n + ' / ' + limit;
    counter.className = 'count' + (n > limit ? ' over' : '');
  };
  ta.addEventListener('input', () => { markDirty(); state.fileDirty = true; updateCount(); });
  const save = h('button', { class: 'primary', onclick: () => saveText(kind, ta, save) }, '保存');
  state.saveAction = () => saveText(kind, ta, save);
  state.fileDirty = false;
  updateCount();
  view.appendChild(h('div', { class: 'editor-head' },
    h('h2', {}, isPersona ? '人设 / personality' : '开场白 / beginning'),
    h('span', { class: 'path' }, path),
    h('div', { class: 'spacer' }),
    counter, save
  ));
  view.appendChild(h('div', { class: 'hint', style: { marginBottom: '10px' } },
    isPersona ? '人设上限 10000 字符；构建时注入角色卡 personality。' : '开场白上限 4000 字符；构建时注入 beginning。'
  ));
  view.appendChild(ta);
  setTimeout(() => ta.focus(), 20);
}
async function saveText(kind, ta, btn) {
  const path = kind === 'persona' ? 'src/persona.txt' : 'src/beginning.txt';
  busy(btn, true, '保存中…');
  try {
    await api('/mmd/api/project/' + state.slug + '/file', { method: 'POST', body: { path, content: ta.value } });
    state.summary[kind] = ta.value; state.dirty = false; state.fileDirty = false;
    toast('已保存 ' + path);
    renderTextEditor(kind);
  } catch (e) { toast(e.message, true); showError('保存失败', e.message); }
  finally { busy(btn, false); }
}

// ---------- worldbook ----------
async function renderWorldbookTab() {
  const seq = beginViewWork();
  viewState('loading', '正在读取世界书…');
  try {
    if (!state.wb) {
      const f = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/file?path=' + encodeURIComponent('src/worldbook.json'));
      if (!viewWorkCurrent(seq)) return;
      const data = JSON.parse(f.content);
      state.wb = data;
      state.wbEntries = Object.entries(data.entries || {});
      state.wbKey = state.wbEntries.length ? state.wbEntries[0][0] : null;
    }
    if (!viewWorkCurrent(seq)) return;
    renderWorldbook(clear($('#view')));
  } catch (e) {
    if (!viewWorkCurrent(seq)) return;
    viewState('error', '读取世界书失败', readErrorText(e), [
      { label: '重试', class: 'primary small', onClick: () => { state.wb = null; state.wbEntries = null; state.wbKey = null; renderWorldbookTab(); } },
      { label: '返回概览', class: 'ghost small', onClick: () => app.switchTab('overview', true) }
    ]);
  } finally { endViewWork(seq); }
}
function getWbEntry() { return (state.wbEntries || []).find(([k]) => k === state.wbKey)?.[1] || null; }
function renderWorldbook(view) {
  clear(view);
  const entries = state.wbEntries || [];
  const sel = getWbEntry();
  const list = h('div', { class: 'wb-list' });
  const renderList = () => {
    clear(list);
    const q = state.wbQuery.trim().toLowerCase();
    for (const [key, e] of entries) {
      const title = e.comment || ('条目 ' + key);
      if (q && !(title + ' ' + (e.content || '') + ' ' + key).toLowerCase().includes(q)) continue;
      list.appendChild(h('button', { class: 'list-item' + (key === state.wbKey ? ' active' : ''), onclick: () => { state.wbKey = key; renderWorldbook(view); } },
        h('span', { class: 'idx' }, e.constant ? '常' : '#' + key),
        h('span', { class: 'nm' }, title),
        h('span', { class: 'meta' }, 'o' + e.order)
      ));
    }
    if (!list.firstChild) list.appendChild(h('div', { class: 'hint', style: { padding: '12px' } }, '没有匹配的条目'));
  };
  const search = h('input', { type: 'search', placeholder: '搜索标题 / 内容 / 序号', value: state.wbQuery });
  search.addEventListener('input', () => { state.wbQuery = search.value; renderList(); });
  const addBtn = h('button', { class: 'small', onclick: () => addWorldbookEntry(view) }, '+ 新条目');
  const saveBtn = h('button', { class: 'small primary', onclick: (e) => saveWorldbook(e.currentTarget) }, '保存世界书');
  state.saveAction = () => saveWorldbook(saveBtn);
  const left = h('div', { class: 'stack' },
    h('div', { class: 'toolbar', style: { margin: '0' } }, search, h('div', { class: 'spacer' }), addBtn),
    h('div', { class: 'card', style: { padding: '10px' } }, list)
  );
  renderList();
  const right = h('div', { class: 'card' });
  if (!sel) right.appendChild(h('div', { class: 'empty-card' }, '左侧没有条目。'));
  else right.appendChild(worldbookForm(sel, view, saveBtn));
  view.appendChild(h('div', { class: 'row', style: { marginBottom: '12px' } },
    h('div', { class: 'hint' }, entries.length + ' 条 · 标题上限 20 字符 · 保存后写回 src/worldbook.json'),
    h('div', { class: 'spacer' }), saveBtn
  ));
  view.appendChild(h('div', { class: 'split wide' }, left, right));
}
function worldbookForm(e, view, saveBtn) {
  const form = h('div', { class: 'form' });
  const field = (label, input, hint) => h('div', { class: 'field' }, h('label', {}, label), input, hint ? h('div', { class: 'hint' }, hint) : null);
  const comment = h('input', { value: e.comment || '', maxlength: '20' });
  comment.addEventListener('input', () => { e.comment = comment.value; markDirty(); });
  const content = h('textarea', { class: 'tall', value: e.content || '', spellcheck: 'false' });
  content.addEventListener('input', () => { e.content = content.value; markDirty(); });
  const key = h('input', { value: e.key ?? '[]', class: 'mono' });
  key.addEventListener('input', () => { e.key = key.value; markDirty(); });
  const key2 = h('input', { value: e.keysecondary ?? '[]', class: 'mono' });
  key2.addEventListener('input', () => { e.keysecondary = key2.value; markDirty(); });
  const num = (v, fn) => { const i = h('input', { type: 'number', value: v ?? 0 }); i.addEventListener('input', () => { fn(Number(i.value) || 0); markDirty(); }); return i; };
  const constant = h('input', { type: 'checkbox', checked: !!e.constant });
  constant.addEventListener('change', () => { e.constant = constant.checked; markDirty(); });
  const disable = h('input', { type: 'checkbox', checked: !!e.disable });
  disable.addEventListener('change', () => { e.disable = disable.checked; markDirty(); });
  form.appendChild(h('div', { class: 'f2' }, field('标题 comment', comment), field('uid', h('input', { value: e.uid ?? '', disabled: true }))));
  form.appendChild(field('内容 content', content));
  form.appendChild(h('div', { class: 'f2' }, field('主关键词 key（JSON 数组字符串）', key), field('次关键词 keysecondary', key2)));
  form.appendChild(h('div', { class: 'f3' },
    field('order', num(e.order, (v) => e.order = v)),
    field('depth', num(e.depth, (v) => e.depth = v)),
    field('position', num(e.position, (v) => e.position = v))
  ));
  form.appendChild(h('div', { class: 'f3' },
    field('role', num(e.role, (v) => e.role = v)),
    field('probability', h('input', { value: e.probability ?? '100.00', oninput: (ev) => { e.probability = ev.target.value; markDirty(); } })),
    h('div', { class: 'field' }, h('label', {}, '开关'),
      h('div', { class: 'checkline' },
        h('label', {}, constant, '常驻 constant'), h('label', {}, disable, '禁用 disable')
      )
    )
  ));
  form.appendChild(h('div', { class: 'row', style: { marginTop: '4px' } },
    h('button', { class: 'danger small', onclick: () => deleteWorldbookEntry(view) }, '删除条目'),
    h('div', { class: 'spacer' }), h('span', { class: 'hint' }, '保存写回整个 entries 对象')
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
  toast('已新增条目，记得保存');
}
function deleteWorldbookEntry(view) {
  if (!state.wbKey) return;
  if (!confirm('删除条目「' + (getWbEntry()?.comment || state.wbKey) + '」？')) return;
  state.wbEntries = state.wbEntries.filter(([k]) => k !== state.wbKey);
  state.wbKey = state.wbEntries.length ? state.wbEntries[0][0] : null;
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
    state.wb = worldbook; state.wbDirty = false; state.dirty = false;
    state.summary.worldbook.count = state.wbEntries.length;
    toast('世界书已保存');
    renderWorldbookTab();
  } catch (e) { toast(e.message, true); showError('保存世界书失败', e.message); }
  finally { busy(btn, false); }
}


// ---------- files ----------
async function renderFilesTab() {
  const seq = beginViewWork();
  viewState('loading', '正在读取文件树…');
  try {
    if (!state.tree) {
      const data = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/tree?path=');
      if (!viewWorkCurrent(seq)) return;
      state.tree = data.tree;
    }
    if (!viewWorkCurrent(seq)) return;
    renderFiles(clear($('#view')));
  } catch (e) {
    if (!viewWorkCurrent(seq)) return;
    viewState('error', '读取文件树失败', readErrorText(e), [
      { label: '重试', class: 'primary small', onClick: () => { state.tree = null; renderFilesTab(); } },
      { label: '返回概览', class: 'ghost small', onClick: () => app.switchTab('overview', true) }
    ]);
  } finally { endViewWork(seq); }
}
function renderFiles(view) {
  clear(view);
  const left = h('div', { class: 'card', style: { padding: '10px' } });
  left.appendChild(h('div', { class: 'row', style: { marginBottom: '8px' } }, h('h3', { style: { margin: '0' } }, '文件'), h('div', { class: 'spacer' }), h('button', { class: 'small ghost', onclick: async () => { state.tree = null; state.files = null; await renderFilesTab(); } }, '刷新')));
  const treeHost = h('div', { class: 'tree' });
  const drawTree = (nodes, host, depth = 0) => {
    for (const n of nodes || []) {
      if (n.type === 'dir') {
        const kids = h('div', { class: 'children' });
        const icon = h('span', { class: 'ic', 'aria-hidden': 'true' }, '▾');
        const node = h('div', { class: 'node', role: 'button', tabindex: '0', 'aria-expanded': 'true' },
          icon, h('span', {}, n.name)
        );
        const toggle = () => {
          const hidden = kids.style.display === 'none';
          kids.style.display = hidden ? '' : 'none';
          node.setAttribute('aria-expanded', hidden ? 'true' : 'false');
          icon.textContent = hidden ? '▾' : '▸';
        };
        node.addEventListener('click', toggle);
        node.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(); }
        });
        host.appendChild(node); host.appendChild(kids); drawTree(n.children || [], kids, depth + 1);
      } else {
        const active = state.filePath === n.path;
        const node = h('div', { class: 'node' + (active ? ' active' : ''), role: 'button', tabindex: '0', onclick: () => openFile(n) },
          h('span', { class: 'ic', 'aria-hidden': 'true' }, TEXT_RE.test(n.name) ? '·' : '×'), h('span', {}, n.name), h('span', { class: 'dim', style: { marginLeft: 'auto', fontSize: '10px' } }, bytes(n.bytes))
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
  if (!state.filePath) right.appendChild(h('div', { class: 'empty-card' }, '点左侧文本文件查看/编辑。只用 src/ 下白名单文件可保存。'));
  else {
    const ok = isWritableFile(state.filePath);
    const pathLabel = h('span', { class: 'path mono' }, state.filePath);
    const save = h('button', { class: 'primary small', disabled: !ok, onclick: () => saveFile(save) }, ok ? '保存' : '只读');
    const ta = h('textarea', { class: 'code', spellcheck: 'false', value: state.fileText ?? '' });
    ta.addEventListener('input', () => { state.fileText = ta.value; state.fileDirty = true; markDirty(); });
    right.appendChild(h('div', { class: 'editor-head' }, h('h2', {}, '文件编辑'), pathLabel, h('div', { class: 'spacer' }), ok ? h('span', { class: 'hint' }, '白名单') : h('span', { class: 'hint' }, '只读'), save));
    if (!ok) right.appendChild(h('div', { class: 'notice' }, '该文件不在写入白名单：人设、开场白、世界书、发布信息、内容数据、资产表、sbk.config.json、src/presets/*.json、src/rules/*.{js,css,html,txt}、src/views/*、src/tests/*.json。'));
    right.appendChild(ta);
    state.saveAction = ok ? () => saveFile(save) : null;
  }
  view.appendChild(h('div', { class: 'split wide' }, left, right));
}
async function openFile(n) {
  if (!TEXT_RE.test(n.name)) { toast('二进制/媒体文件请到资产页查看', true); return; }
  if (n.bytes > 3 * 1024 * 1024) { toast('文件超过 3MB，工作台不打开', true); return; }
  const seq = state.viewSeq;
  const slug = state.slug;
  const token = ++state.fileToken;
  try {
    const f = await api('/mmd/api/project/' + encodeURIComponent(slug) + '/file?path=' + encodeURIComponent(n.path));
    if (token !== state.fileToken || seq !== state.viewSeq || slug !== state.slug || state.tab !== 'files') return;
    state.filePath = n.path; state.fileText = f.content; state.fileDirty = false; state.dirty = false;
    renderFilesTab();
  } catch (e) {
    if (token !== state.fileToken || seq !== state.viewSeq || slug !== state.slug) return;
    toast(e.message, true);
  }
}
async function saveFile(btn) {
  if (!state.filePath) return;
  busy(btn, true, '保存中…');
  try {
    await api('/mmd/api/project/' + state.slug + '/file', { method: 'POST', body: { path: state.filePath, content: state.fileText ?? '' } });
    state.dirty = false; state.fileDirty = false; toast('已保存 ' + state.filePath);
    state.tree = null; renderFilesTab();
  } catch (e) { toast(e.message, true); showError('保存失败', e.message); }
  finally { busy(btn, false); }
}

// ---------- rules ----------
async function renderRulesTab() {
  const seq = beginViewWork();
  viewState('loading', '正在读取规则…');
  try {
    const data = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/rules');
    if (!viewWorkCurrent(seq)) return;
    state.rules = data.rules || [];
    drawRules(clear($('#view')));
  } catch (e) {
    if (!viewWorkCurrent(seq)) return;
    viewState('error', '读取规则失败', readErrorText(e), [
      { label: '重试', class: 'primary small', onClick: () => renderRulesTab() },
      { label: '返回概览', class: 'ghost small', onClick: () => app.switchTab('overview', true) }
    ]);
  } finally { endViewWork(seq); }
}
function drawRules(view) {
  clear(view);
  const rules = state.rules || [];
  if (!rules.length) {
    view.appendChild(h('div', { class: 'empty' }, '这个项目还没有场景规则。在 src/sbk.config.json 的 sceneRules 里添加，或把大脚本放到 src/rules/ 后用 @file: 引用。'));
    return;
  }
  const split = h('div', { class: 'split wide' });
  const left = h('div', { class: 'card' },
    h('div', { class: 'row' }, h('h3', { style: { margin: '0' } }, '场景规则'), h('div', { class: 'spacer' }), h('span', { class: 'hint' }, rules.length + ' 条'))
  );
  const list = h('div', { class: 'list', style: { marginTop: '8px', maxHeight: 'calc(100vh - 300px)', overflow: 'auto' } });
  for (const rule of rules) {
    list.appendChild(h('button', { class: 'list-item' + (rule.scriptName === state.ruleName ? ' active' : ''), onclick: () => selectRule(rule.scriptName) },
      h('span', { class: 'idx' }, String(rule.index + 1).padStart(2, '0')),
      h('span', { class: 'nm' }, rule.scriptName),
      h('span', { class: 'meta' }, rule.kind + ' · ' + bytes(rule.bytes))
    ));
  }
  left.appendChild(list);
  split.appendChild(left);

  const right = h('div', { class: 'card' });
  if (!state.ruleName) {
    right.appendChild(h('div', { class: 'hint' }, '从左侧选一条规则。'));
  } else {
    const meta = state.ruleMeta || rules.find((r) => r.scriptName === state.ruleName) || {};
    const ta = h('textarea', { class: 'code', spellcheck: 'false', value: state.ruleText || '' });
    const count = h('span', { class: 'count' }, (state.ruleText || '').length + ' 字符');
    ta.addEventListener('input', () => {
      state.ruleText = ta.value; state.ruleDirty = true; state.dirty = true;
      count.textContent = ta.value.length + ' 字符';
    });
    const save = h('button', { class: 'primary small' }, '保存规则');
    const saveRule = async () => {
      busy(save, true, '保存中…');
      try {
        const r = await api('/mmd/api/project/' + state.slug + '/rule', { method: 'POST', body: { name: state.ruleName, replaceString: state.ruleText } });
        state.ruleMeta = r; state.ruleDirty = false; state.dirty = false;
        toast('已保存：' + r.scriptName + ' · ' + bytes(r.bytes));
        state.rules = null;
        await renderRulesTab();
      } catch (e) {
        toast('保存失败：' + e.message, true);
        showError('规则未写入', e.message);
      } finally { busy(save, false); }
    };
    save.addEventListener('click', saveRule);
    state.saveAction = saveRule;
    right.appendChild(h('div', { class: 'row', style: { marginBottom: '10px' } },
      h('h2', { style: { margin: '0', fontSize: '15px' } }, state.ruleName),
      h('span', { class: 'tag' }, meta.kind || 'text'),
      h('span', { class: 'tag' }, meta.source === 'file' ? '外置文件' : '内联'),
      h('span', { class: 'hint mono' }, meta.file || 'sbk.config.json'),
      h('div', { class: 'spacer' }),
      count,
      save
    ));
    right.appendChild(h('div', { class: 'hint', style: { marginBottom: '8px' } },
      '保存前会跑脚本语法检查；图片 / 音频 / 视频 / 其他资产不在这里，去「资产」页。'));
    right.appendChild(ta);
  }
  split.appendChild(right);
  view.appendChild(split);
}
async function selectRule(name) {
  if (state.ruleDirty && !window.confirm('当前规则还没保存，放弃修改？')) return;
  const seq = state.viewSeq;
  const slug = state.slug;
  try {
    const r = await api('/mmd/api/project/' + encodeURIComponent(slug) + '/rule?name=' + encodeURIComponent(name));
    if (seq !== state.viewSeq || slug !== state.slug || state.tab !== 'rules') return;
    state.ruleName = name; state.ruleText = r.replaceString; state.ruleMeta = r; state.ruleDirty = false;
    drawRules(clear($('#view')));
  } catch (e) {
    if (seq !== state.viewSeq || slug !== state.slug) return;
    toast('读取规则失败：' + e.message, true);
  }
}


export { renderTextEditor, renderWorldbookTab, renderFilesTab, renderRulesTab };
