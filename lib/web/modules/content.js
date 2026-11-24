import {
  $, state, app, EMBED, AUTH_TOKEN, TEXT_RE, isWritableFile, h, append, frag, clear, captureScroll, restoreScroll, bytes, fmtTime, ruleCountText, toast, readErrorText, anyPending, setPending, syncActionButtons, pendingLine, setViewBusy, beginViewWork, viewWorkCurrent, endViewWork, viewActions, viewState, projectErrorView, focusables, activeDialog, trapDialogFocus, markDirty, guardDirty, api, errorText, problemRows, busy, showError, openModal, closeModal
} from './core.js';
import { assetTypeOf, artThumb, openArtworkItem } from './assets.js';

// ---------- content ----------
let schemaAssetListSeq = 0;
async function renderContentTab(opts = {}) {
  if (!state.summary.content) { clear($('#view')).appendChild(h('div', { class: 'empty' }, '该项目没有内容库。')); return; }
  if (state.summary.content.mode !== 'schema') {
    clear($('#view')).appendChild(h('div', { class: 'empty' }, '该项目内容库缺少 content.schema；当前插件只支持 schema 内容库。'));
    return;
  }
  return renderSchemaContentTab(opts);
}

function resolveRecordImageSrc(raw) {
  const val = String(raw == null ? '' : raw).trim();
  if (!val) return '';
  if (val.startsWith('@')) {
    const name = val.slice(1).trim();
    const item = (state.artwork || []).find((x) => String(x && x.name || '').trim() === name);
    return item && assetTypeOf(item) === 'image' ? String(item.src || '').trim() : '';
  }
  return /^(https?:|data:image\/)/i.test(val) ? val : '';
}

// ---------- schema content ----------
function schemaType(schema, typeId) { return (schema.types && schema.types[typeId]) || null; }
function schemaFields(schema, typeId, seen = new Set()) {
  const type = schemaType(schema, typeId);
  if (!type || seen.has(typeId)) return [];
  const next = new Set(seen).add(typeId);
  const out = [];
  const put = (field) => {
    if (!field || typeof field.key !== 'string') return;
    const index = out.findIndex((item) => item.key === field.key);
    if (index >= 0) out[index] = field; else out.push(field);
  };
  for (const parent of [].concat(type.extends || [])) for (const field of schemaFields(schema, parent, next)) put(field);
  for (const setName of [].concat(type.fieldSets || [])) for (const field of ((schema.fieldSets || {})[setName] || [])) put(field);
  for (const field of (type.fields || [])) put(field);
  return out;
}
function schemaGroups(schema, typeId) {
  const type = schemaType(schema, typeId);
  const out = [];
  const add = (group) => { if (group && group.key && !out.some((item) => item.key === group.key)) out.push(group); };
  for (const parent of [].concat(type && type.extends || [])) for (const group of schemaGroups(schema, parent)) add(group);
  for (const group of (type && type.groups || [])) add(group);
  return out.sort((a, b) => (a.order || 0) - (b.order || 0));
}
function schemaCollectionFields(collection) {
  return schemaFields(state.contentSchema, collection && collection.type);
}
function schemaSingletonFields(id) {
  const singleton = (state.contentSchema.singletons || {})[id];
  if (!singleton) return [];
  const out = [];
  const put = (field) => { if (!field || typeof field.key !== 'string') return; const i = out.findIndex((item) => item.key === field.key); if (i >= 0) out[i] = field; else out.push(field); };
  for (const setName of [].concat(singleton.fieldSets || [])) for (const field of ((state.contentSchema.fieldSets || {})[setName] || [])) put(field);
  for (const field of (singleton.fields || [])) put(field);
  return out;
}
function schemaOptionItems(field) {
  const raw = typeof field.vocabulary === 'string'
    ? ((state.contentSchema.vocabularies || {})[field.vocabulary] || [])
    : (typeof field.options === 'string' ? ((state.contentSchema.vocabularies || {})[field.options] || []) : (field.options || []));
  return [].concat(raw).map((item) => typeof item === 'string' ? { value: item, label: item } : { value: item.value, label: item.label || item.value });
}
function schemaClone(value) { return JSON.parse(JSON.stringify(value)); }
function contentCollections() { return Object.entries(state.contentSchema.collections || {}).map(([id, value]) => ({ id, ...value })); }
function contentSingletons() { return Object.entries(state.contentSchema.singletons || {}).map(([id, value]) => ({ id, ...value })); }
function contentRecords(collectionId) {
  if (!state.contentData.collections) state.contentData.collections = {};
  if (!Array.isArray(state.contentData.collections[collectionId])) state.contentData.collections[collectionId] = [];
  return state.contentData.collections[collectionId];
}
function contentCollection() { return contentCollections().find((item) => item.id === state.contentCollection) || contentCollections()[0] || null; }
function contentRecord() {
  const collection = contentCollection();
  if (!collection) return null;
  const rows = contentRecords(collection.id);
  return rows.find((row) => row.id === state.contentRecordId) || rows[0] || null;
}
function contentSingletonValue(id) {
  if (!state.contentData.singletons) state.contentData.singletons = {};
  if (!state.contentData.singletons[id] || typeof state.contentData.singletons[id] !== 'object') state.contentData.singletons[id] = {};
  return state.contentData.singletons[id];
}
function missingAssetRefs(data, schema = state.contentSchema) {
  if (!schema || !data) return [];
  const names = new Set((state.artwork || []).map((item) => String(item && item.name || '').trim()).filter(Boolean));
  const missing = [];
  const inspect = (value, where, field) => {
    if (typeof value !== 'string') return;
    const raw = value.trim();
    if (!raw.startsWith('@')) return;
    const name = raw.slice(1).trim();
    if (!name || names.has(name)) return;
    missing.push(where + '「' + (field.label || field.key) + '」引用了资产表里没有的「' + name + '」');
  };
  for (const [id, collection] of Object.entries(schema.collections || {})) {
    const rows = data.collections && Array.isArray(data.collections[id]) ? data.collections[id] : [];
    const fields = schemaFields(schema, collection.type).filter((field) => field.type === 'asset');
    if (!fields.length) continue;
    for (const row of rows) {
      for (const field of fields) inspect(row && row[field.key], '记录「' + id + '/' + String(row && row.id || '?') + '」的', field);
    }
  }
  for (const [id] of Object.entries(schema.singletons || {})) {
    const value = data.singletons && data.singletons[id];
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const fields = schemaSingletonFields(id).filter((field) => field.type === 'asset');
    for (const field of fields) inspect(value[field.key], '单例「' + id + '」的', field);
  }
  return [...new Set(missing)];
}
function contentRecordTitle(collection, record) {
  const key = collection.titleField || 'name';
  return String(record && record[key] || record && record.id || '未命名');
}
function contentRecordSubtitle(collection, record) {
  const key = collection.subtitleField;
  return key ? String(record && record[key] || '') : String(record && record.id || '');
}
function newRecordId(collection) {
  const rows = contentRecords(collection.id);
  const prefix = String(collection.idPrefix || collection.id.replace(/s$/, '') || 'rec').replace(/[^a-z0-9_-]/g, '') || 'rec';
  let index = rows.length + 1;
  while (rows.some((row) => String(row.id) === prefix + index)) index += 1;
  return prefix + index;
}
function defaultRecordValue(field) {
  if (field.default !== undefined) return schemaClone(field.default);
  if (field.type === 'multiselect' || field.type === 'tags' || field.type === 'list') return [];
  if (field.type === 'boolean') return false;
  if (field.type === 'number') return undefined;
  if (field.type === 'json') return {};
  return '';
}
function newSchemaRecord(collection) {
  const record = { id: newRecordId(collection) };
  for (const field of schemaCollectionFields(collection)) {
    const value = defaultRecordValue(field);
    if (value !== undefined) record[field.key] = value;
  }
  Object.assign(record, schemaClone(collection.defaults || {}));
  contentRecords(collection.id).push(record);
  state.contentRecordId = record.id;
  state.contentSection = 'records';
  markDirty();
  renderSchemaContent($('#view'));
  const active = $('#view .char-list .char.active');
  if (active) active.scrollIntoView({ block: 'nearest' });
  toast('已新增记录，保存前可继续编辑');
}
function deleteSchemaRecord(collection, record) {
  if (!record || !confirm('删除记录「' + contentRecordTitle(collection, record) + '」？')) return;
  const current = contentRecords(collection.id);
  const idx = current.indexOf(record);
  const next = current.filter((row) => row !== record);
  state.contentData.collections[collection.id] = next;
  state.contentRecordId = next.length ? next[Math.min(Math.max(0, idx), next.length - 1)].id : null;
  markDirty();
  renderSchemaContent($('#view'));
}
function cloneSchemaRecord(collection, record) {
  if (!record) return;
  const copy = schemaClone(record);
  copy.id = newRecordId(collection);
  if (collection.primary && copy[collection.primary.field] === collection.primary.value) copy[collection.primary.field] = '';
  const rows = contentRecords(collection.id);
  const index = rows.indexOf(record);
  rows.splice(index + 1, 0, copy);
  state.contentRecordId = copy.id;
  markDirty();
  renderSchemaContent($('#view'));
  toast('已复制为新记录，保存后生效');
}
function moveSchemaRecordTo(collection, record, anchor, after) {
  const rows = contentRecords(collection.id);
  const from = rows.indexOf(record);
  const target = rows.indexOf(anchor);
  if (from < 0 || target < 0 || from === target) return false;
  const [item] = rows.splice(from, 1);
  let index = target > from ? target - 1 : target;
  if (after) index += 1;
  rows.splice(index, 0, item);
  markDirty();
  return true;
}
function moveSchemaRecord(collection, record, delta) {
  const rows = contentRecords(collection.id);
  const index = rows.indexOf(record);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= rows.length) return;
  const [item] = rows.splice(index, 1);
  rows.splice(target, 0, item);
  markDirty();
  renderSchemaContent($('#view'));
}
function openRecordExport(collection) {
  const rows = contentRecords(collection.id);
  const text = JSON.stringify(rows, null, 2);
  const ta = h('textarea', { class: 'code', style: { minHeight: '42vh' }, readonly: true, value: text });
  const copy = h('button', { class: 'primary small', onclick: async (e) => {
    const button = e.currentTarget;
    try { await navigator.clipboard.writeText(text); toast('已复制 ' + rows.length + ' 条记录'); }
    catch { ta.select(); toast('浏览器拒绝剪贴板，已选中文本', true); }
    finally { busy(button, false); }
  } }, '复制 JSON');
  openModal(frag(
    h('h2', { style: { margin: '0 0 8px', fontSize: '16px' } }, '导出「' + (collection.label || collection.id) + '」'),
    h('div', { class: 'hint', style: { marginBottom: '8px' } }, rows.length + ' 条记录；按 id 保留，可直接改完再导入。'),
    ta,
    h('div', { class: 'row', style: { marginTop: '10px' } }, h('div', { class: 'spacer' }), copy, h('button', { class: 'small', onclick: closeModal }, '关闭'))
  ));
}
function openRecordImport(collection) {
  const ta = h('textarea', { class: 'code', style: { minHeight: '42vh' }, placeholder: 'JSON 数组：[{ "id": "alan", ... }]' });
  const apply = h('button', { class: 'primary small', onclick: (e) => {
    let rows;
    try { rows = JSON.parse(ta.value); } catch (error) { toast('JSON 解析失败：' + error.message, true); return; }
    if (!Array.isArray(rows)) { toast('导入内容必须是数组', true); return; }
    if (rows.some((row) => !row || typeof row !== 'object' || Array.isArray(row) || !row.id)) { toast('每条记录都要有 id', true); return; }
    if (!confirm('导入 ' + rows.length + ' 条？同 id 会覆盖，未保存前可撤销。')) return;
    const current = contentRecords(collection.id);
    for (const row of rows) {
      const index = current.findIndex((item) => String(item.id) === String(row.id));
      if (index >= 0) current[index] = schemaClone(row);
      else current.push(schemaClone(row));
    }
    state.contentRecordId = String(rows[0].id);
    markDirty();
    closeModal();
    renderContentTab();
    toast('已导入，保存后写入 content.json');
  } }, '导入到当前数据');
  openModal(frag(
    h('h2', { style: { margin: '0 0 8px', fontSize: '16px' } }, '导入「' + (collection.label || collection.id) + '」'),
    h('div', { class: 'hint', style: { marginBottom: '8px' } }, 'JSON 数组；按 id 覆盖或追加。导入只改当前编辑状态，点「保存数据」才落盘。'),
    ta,
    h('div', { class: 'row', style: { marginTop: '10px' } }, h('div', { class: 'spacer' }), h('button', { class: 'small', onclick: closeModal }, '取消'), apply)
  ));
}

async function renderSchemaContentTab(opts = {}) {
  if (state.artwork && state.contentSchema && state.contentData) {
    renderSchemaContent($('#view'), opts);
    return;
  }
  const seq = beginViewWork();
  viewState('loading', '正在读取 schema 内容库…');
  try {
    if (!state.artwork) {
      try {
        const art = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/artwork');
        if (!viewWorkCurrent(seq)) return;
        state.artwork = art.items || [];
      } catch (e) {
        if (!viewWorkCurrent(seq)) return;
        state.artwork = [];
        toast('读取资产表失败：' + e.message, true);
      }
    }
    if (!state.contentSchema || !state.contentData) {
      const info = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/content');
      if (!viewWorkCurrent(seq)) return;
      state.contentSchema = info.schema;
      state.contentData = info.data;
      state.contentSummary = info.summary;
      if (!state.contentCollection || !(state.contentSchema.collections || {})[state.contentCollection]) state.contentCollection = Object.keys(state.contentSchema.collections || {})[0] || null;
      if (!state.contentSingleton || !(state.contentSchema.singletons || {})[state.contentSingleton]) state.contentSingleton = Object.keys(state.contentSchema.singletons || {})[0] || null;
      const collection = contentCollection();
      const rows = collection ? contentRecords(collection.id) : [];
      if (!state.contentRecordId || !rows.some((row) => row.id === state.contentRecordId)) state.contentRecordId = rows[0]?.id || null;
      if (!state.contentSection || (state.contentSection === 'records' && !collection) || (state.contentSection === 'singletons' && !state.contentSingleton)) {
        state.contentSection = collection ? 'records' : state.contentSingleton ? 'singletons' : 'schema';
      }
    }
    if (!viewWorkCurrent(seq)) return;
    renderSchemaContent($('#view'), { preserveScroll: false, ...opts });
  } catch (e) {
    if (!viewWorkCurrent(seq)) return;
    viewState('error', '读取 schema 内容库失败', readErrorText(e), [
      { label: '重试', class: 'primary small', onClick: () => { state.artwork = null; state.contentSchema = null; state.contentData = null; state.contentSummary = null; renderContentTab(); } },
      { label: '返回概览', class: 'ghost small', onClick: () => app.switchTab('overview', true) }
    ]);
  } finally { endViewWork(seq); }
}
function renderSchemaContent(view, opts = {}) {
  const scroll = opts.preserveScroll === false ? null : captureScroll(view);
  clear(view);
  const primarySections = [['records', '记录集合'], ['singletons', '单例文档']];
  const devSections = [['views', '视图代码'], ['schema', 'Schema 结构'], ['raw', '原始 JSON']];
  const summary = state.contentSummary || {};
  const toolbar = h('div', { class: 'row wrap', style: { marginBottom: '16px' } },
    h('div', { class: 'subtabs' }, ...primarySections.map(([id, label]) => h('button', {
      type: 'button',
      class: 'subtab' + (state.contentSection === id ? ' active' : ''),
      onclick: () => { state.contentSection = id; renderSchemaContent($('#view'), { preserveScroll: false }); }
    }, label))),
    h('div', { class: 'subtabs', style: { opacity: '.88' } }, ...devSections.map(([id, label]) => h('button', {
      type: 'button',
      class: 'subtab' + (state.contentSection === id ? ' active' : ''),
      onclick: () => { state.contentSection = id; renderSchemaContent($('#view'), { preserveScroll: false }); }
    }, label))),
    h('div', { class: 'spacer' }),
    h('span', { class: 'hint' }, (summary.collections || []).length + ' 集合 · ' + (summary.records || 0) + ' 记录'),
    h('button', { class: 'primary small', type: 'button', onclick: (e) => saveSchemaData(e.currentTarget) }, '保存数据')
  );
  state.saveAction = () => saveSchemaData(null);
  const wrap = h('div', { class: 'page-wide' });
  wrap.appendChild(toolbar);
  const body = h('div');
  wrap.appendChild(body);
  view.appendChild(wrap);
  if (state.contentSection === 'records') renderSchemaRecords(body);
  else if (state.contentSection === 'singletons') renderSchemaSingletons(body);
  else if (state.contentSection === 'views') renderSchemaViews(body);
  else if (state.contentSection === 'schema') renderSchemaEditor(body);
  else renderSchemaRaw(body);
  if (scroll) restoreScroll(scroll, view);
  else view.scrollTop = 0;
}
function renderSchemaRecords(host) {
  const collections = contentCollections();
  if (!collections.length) { host.appendChild(h('div', { class: 'empty' }, '这个 schema 没有 collection；去「Schema」加一个。')); return; }
  if (!collections.some((item) => item.id === state.contentCollection)) state.contentCollection = collections[0].id;
  const collection = contentCollection();
  const rows = contentRecords(collection.id);
  if (!rows.some((row) => row.id === state.contentRecordId)) state.contentRecordId = rows[0]?.id || null;
  const collectionList = h('div', { class: 'list', dataset: { scrollKey: 'content-collections' } });
  for (const item of collections) {
    const count = contentRecords(item.id).length;
    collectionList.appendChild(h('button', {
      type: 'button',
      class: 'list-item' + (item.id === state.contentCollection ? ' active' : ''),
      onclick: () => {
        state.contentCollection = item.id;
        state.contentRecordId = contentRecords(item.id)[0]?.id || null;
        const view = $('#view');
        const snap = captureScroll(view);
        if (snap) snap.regions.delete('content-records');
        renderSchemaContent(view, { preserveScroll: false });
        if (snap) restoreScroll(snap, view);
      }
    },
      h('span', { class: 'nm' }, item.label || item.id), h('span', { class: 'meta' }, count + ' 条')
    ));
  }
  const right = h('div', { class: 'card' });
  const drawDetail = () => {
    const view = $('#view');
    const viewTop = view ? view.scrollTop : 0;
    clear(right);
    const current = contentRecord();
    if (!current) right.appendChild(h('div', { class: 'empty-card' }, '这个集合没有记录。'));
    else right.appendChild(schemaRecordForm(collection, current));
    if (view) view.scrollTop = viewTop;
  };
  const list = h('div', { class: 'char-list', dataset: { scrollKey: 'content-records' } });
  const clearDropMarks = () => {
    for (const el of list.children) el.classList.remove('dragging', 'drop-before', 'drop-after');
  };
  const drawList = () => {
    const prevTop = list.scrollTop;
    clear(list);
    const q = state.contentQuery.trim().toLowerCase();
    rows.forEach((row, index) => {
      const title = contentRecordTitle(collection, row);
      const subtitle = contentRecordSubtitle(collection, row);
      if (q && !(row.id + ' ' + title + ' ' + subtitle).toLowerCase().includes(q)) return;
      const imageField = collection.imageField;
      const imageSrc = imageField ? resolveRecordImageSrc(row[imageField]) : '';
      const image = imageSrc ? h('img', { src: imageSrc, alt: title, loading: 'lazy' }) : null;
      const item = h('button', {
        type: 'button',
        class: 'char' + (row.id === state.contentRecordId ? ' active' : ''),
        draggable: 'true',
        title: '拖拽调整顺序',
        onclick: () => {
          state.contentRecordId = row.id;
          drawList();
          drawDetail();
        }
      },
        image,
        h('div', { style: { flex: '1', minWidth: '0' } },
          h('div', { class: 'cn' }, title),
          h('div', { class: 'cm' }, (index + 1) + '. ' + row.id + (subtitle && subtitle !== row.id ? ' · ' + subtitle : ''))
        )
      );
      item.addEventListener('dragstart', (event) => {
        state.dragRecordId = row.id;
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = 'move';
          try { event.dataTransfer.setData('text/plain', row.id); } catch {}
        }
        item.classList.add('dragging');
      });
      item.addEventListener('dragover', (event) => {
        if (!state.dragRecordId || state.dragRecordId === row.id) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        const rect = item.getBoundingClientRect();
        const after = event.clientY > rect.top + rect.height / 2;
        clearDropMarks();
        item.classList.add(after ? 'drop-after' : 'drop-before');
      });
      item.addEventListener('dragleave', () => item.classList.remove('drop-before', 'drop-after'));
      item.addEventListener('drop', (event) => {
        event.preventDefault();
        const draggedId = state.dragRecordId;
        state.dragRecordId = null;
        clearDropMarks();
        if (!draggedId || draggedId === row.id) return;
        const dragged = rows.find((entry) => String(entry.id) === draggedId);
        const rect = item.getBoundingClientRect();
        const after = event.clientY > rect.top + rect.height / 2;
        if (dragged && moveSchemaRecordTo(collection, dragged, row, after)) drawList();
      });
      item.addEventListener('dragend', () => {
        state.dragRecordId = null;
        clearDropMarks();
      });
      list.appendChild(item);
    });
    if (!list.firstChild) list.appendChild(h('div', { class: 'hint', style: { padding: '12px' } }, '这个集合还没有记录'));
    list.scrollTop = prevTop;
  };
  drawList();
  drawDetail();
  const search = h('input', { type: 'search', placeholder: '搜索记录', value: state.contentQuery });
  search.addEventListener('input', () => { state.contentQuery = search.value; drawList(); });
  const left = h('div', { class: 'stack' },
    h('div', { class: 'card', style: { padding: '10px' } }, collectionList),
    h('div', { class: 'card', style: { padding: '10px', marginTop: '10px' } },
      h('div', { class: 'toolbar', style: { margin: '0 0 8px' } }, search),
      h('div', { class: 'row wrap', style: { marginBottom: '8px' } },
        h('button', { class: 'small', onclick: () => newSchemaRecord(collection) }, '+ 新记录'),
        h('button', { class: 'small ghost', onclick: () => openRecordImport(collection) }, '导入'),
        h('button', { class: 'small ghost', onclick: () => openRecordExport(collection) }, '导出'),
        h('div', { class: 'spacer' }),
        h('span', { class: 'hint' }, rows.length + ' 条')
      ),
      list
    )
  );
  host.appendChild(h('div', { class: 'content-grid' }, left, right));
}
function schemaRecordForm(collection, record) {
  const form = h('div', { class: 'form' });
  form.appendChild(h('div', { class: 'row wrap', style: { marginBottom: '10px' } },
    h('h3', { style: { margin: '0' } }, contentRecordTitle(collection, record)),
    h('span', { class: 'tag' }, record.id),
    h('div', { class: 'spacer' }),
    h('button', { class: 'small ghost', onclick: () => cloneSchemaRecord(collection, record) }, '复制'),
    h('button', { class: 'small ghost', type: 'button', title: '上移记录', 'aria-label': '上移记录', onclick: () => moveSchemaRecord(collection, record, -1) }, '↑'),
    h('button', { class: 'small ghost', type: 'button', title: '下移记录', 'aria-label': '下移记录', onclick: () => moveSchemaRecord(collection, record, 1) }, '↓'),
    h('button', { class: 'danger small', onclick: () => deleteSchemaRecord(collection, record) }, '删除记录')
  ));
  const fields = schemaCollectionFields(collection);
  const groups = schemaGroups(state.contentSchema, collection.type);
  const grouped = new Map();
  for (const field of fields) {
    const key = field.group || '';
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(field);
  }
  const order = [...groups.map((group) => group.key), ...grouped.keys()].filter((key, index, all) => all.indexOf(key) === index);
  for (const groupKey of order) {
    const list = grouped.get(groupKey) || [];
    if (!list.length) continue;
    const label = (groups.find((group) => group.key === groupKey) || {}).label || groupKey || '未分组';
    form.appendChild(h('h3', { style: { marginTop: '12px' } }, label));
    for (const field of list) form.appendChild(schemaFieldInput(record, field));
  }
  form.appendChild(h('div', { class: 'row', style: { marginTop: '16px' } },
    h('div', { class: 'spacer' }),
    h('button', { class: 'primary small', onclick: (e) => saveSchemaData(e.currentTarget) }, '保存数据')
  ));
  return form;
}
function schemaFieldInput(record, field) {
  const value = record[field.key];
  const label = h('label', {}, field.label || field.key, field.required ? h('span', { class: 'badge', style: { marginLeft: '6px' } }, '必填') : null);
  const wrap = (input) => h('div', { class: 'field' }, label, input, field.help ? h('div', { class: 'hint' }, field.help) : null);
  if (field.type === 'longtext') {
    const ta = h('textarea', { rows: 4, value: value == null ? '' : String(value) });
    ta.addEventListener('input', () => { record[field.key] = ta.value; markDirty(); });
    return wrap(ta);
  }
  if (field.type === 'text' || field.type === 'color') {
    const input = h('input', { value: value == null ? '' : String(value) });
    input.addEventListener('input', () => { record[field.key] = input.value; markDirty(); });
    return wrap(input);
  }
  if (field.type === 'number') {
    const input = h('input', { type: 'number', value: value == null ? '' : value, step: field.step ?? 'any', min: field.min, max: field.max });
    input.addEventListener('input', () => { record[field.key] = input.value === '' ? undefined : Number(input.value); markDirty(); });
    return wrap(input);
  }
  if (field.type === 'boolean') {
    const input = h('input', { type: 'checkbox', checked: value === true });
    input.addEventListener('change', () => { record[field.key] = input.checked; markDirty(); });
    return wrap(h('label', { class: 'checkline' }, input, value === true ? 'true' : 'false'));
  }
  if (field.type === 'select') {
    const select = h('select', {});
    select.appendChild(h('option', { value: '' }, '—'));
    for (const item of schemaOptionItems(field)) select.appendChild(h('option', { value: item.value, selected: value === item.value }, item.label));
    select.addEventListener('change', () => { record[field.key] = select.value; markDirty(); });
    return wrap(select);
  }
  if (field.type === 'tags') {
    const host = h('div', { class: 'tags-editor' });
    const suggestions = schemaOptionItems(field);
    const draw = () => {
      clear(host);
      const arr = Array.isArray(record[field.key]) ? record[field.key] : [];
      record[field.key] = arr;
      const selected = h('div', { class: 'chips' });
      arr.forEach((item, index) => selected.appendChild(h('span', { class: 'chip on' }, String(item), h('button', { type: 'button', title: '移除标签', 'aria-label': '移除标签 ' + String(item), onclick: () => { arr.splice(index, 1); markDirty(); draw(); } }, '×'))));
      if (!arr.length) selected.appendChild(h('span', { class: 'hint' }, '还没有标签'));
      const pool = h('div', { class: 'chips' });
      for (const item of suggestions.filter((item) => !arr.includes(item.value))) pool.appendChild(h('button', { class: 'chip', title: '建议标签，点击加入', onclick: () => { arr.push(item.value); markDirty(); draw(); } }, item.label));
      if (!pool.childNodes.length) pool.appendChild(h('span', { class: 'hint' }, '没有剩余建议'));
      const custom = h('input', { placeholder: '自由输入，回车添加…', style: { width: '170px', padding: '4px 8px', fontSize: '11.5px' } });
      const add = () => {
        const raw = custom.value.trim();
        if (!raw) return;
        if (!arr.includes(raw)) arr.push(raw);
        custom.value = '';
        markDirty();
        draw();
        const next = host.querySelector('.tag-custom input');
        if (next) next.focus();
      };
      custom.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); add(); } });
      host.appendChild(h('div', { class: 'tag-group' }, h('div', { class: 'tag-group-label' }, '已选'), selected));
      host.appendChild(h('div', { class: 'tag-group' }, h('div', { class: 'tag-group-label' }, '建议'), pool));
      host.appendChild(h('div', { class: 'tag-group tag-custom' }, h('div', { class: 'tag-group-label' }, '自由输入'), h('div', { class: 'row' }, custom, h('button', { class: 'chip', onclick: add }, '+'))));
    };
    draw();
    return wrap(host);
  }
  if (field.type === 'multiselect' || field.type === 'list') {
    const host = h('div', { class: 'chips' });
    const items = field.type === 'multiselect' ? schemaOptionItems(field) : [];
    const draw = () => {
      clear(host);
      const arr = Array.isArray(record[field.key]) ? record[field.key] : [];
      record[field.key] = arr;
      arr.forEach((item, index) => host.appendChild(h('span', { class: 'chip on' }, String(item), h('button', { type: 'button', title: '移除', 'aria-label': '移除 ' + String(item), onclick: () => { arr.splice(index, 1); markDirty(); draw(); } }, '×'))));
      for (const item of items.filter((item) => !arr.includes(item.value))) host.appendChild(h('button', { class: 'chip', type: 'button', title: '加入标签', onclick: () => { arr.push(item.value); markDirty(); draw(); } }, item.label));
      const custom = h('input', { placeholder: field.type === 'list' ? '添加…' : '自定义…', style: { width: '120px', padding: '2px 7px', fontSize: '11px' } });
      const add = () => {
        const raw = custom.value.trim();
        if (!raw) return;
        let next = raw;
        if (field.type === 'list' && (field.itemType || 'text') === 'number') next = Number(raw);
        if (field.type === 'list' && typeof next === 'number' && !Number.isFinite(next)) { toast('需要数字', true); return; }
        if (!arr.includes(next)) arr.push(next);
        custom.value = ''; markDirty(); draw();
      };
      custom.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); add(); } });
      host.appendChild(custom);
      host.appendChild(h('button', { class: 'chip', onclick: add }, '+'));
    };
    draw();
    return wrap(host);
  }
  if (field.type === 'ref') {
    const target = contentCollections().find((item) => item.id === field.to);
    const targetRows = target ? contentRecords(target.id) : [];
    if (field.multiple === true) {
      const host = h('div', { class: 'chips' });
      const draw = () => {
        clear(host);
        const arr = Array.isArray(record[field.key]) ? record[field.key] : [];
        record[field.key] = arr;
        for (const id of arr) {
          const row = targetRows.find((item) => item.id === id);
          host.appendChild(h('span', { class: 'chip on' }, contentRecordTitle(target || { id: field.to }, row || { id }), h('button', { type: 'button', title: '移除引用', 'aria-label': '移除引用', onclick: () => { const index = arr.indexOf(id); if (index >= 0) arr.splice(index, 1); markDirty(); draw(); } }, '×')));
        }
        const select = h('select', {});
        select.appendChild(h('option', { value: '' }, '选择引用…'));
        for (const row of targetRows.filter((row) => !arr.includes(row.id))) select.appendChild(h('option', { value: row.id }, contentRecordTitle(target, row)));
        select.addEventListener('change', () => { if (!select.value) return; arr.push(select.value); markDirty(); draw(); });
        host.appendChild(select);
      };
      draw();
      return wrap(host);
    }
    const select = h('select', {});
    select.appendChild(h('option', { value: '' }, '—'));
    for (const row of targetRows) select.appendChild(h('option', { value: row.id, selected: value === row.id }, contentRecordTitle(target || { id: field.to }, row)));
    select.addEventListener('change', () => { record[field.key] = select.value; markDirty(); });
    return wrap(select);
  }
  if (field.type === 'asset') {
    const listId = 'asset-list-' + (++schemaAssetListSeq);
    const assets = (state.artwork || []).filter((item) => String(item.name || '').trim());
    const byName = (name) => assets.find((item) => String(item.name || '').trim() === name) || null;
    const input = h('input', { value: value == null ? '' : String(value), placeholder: '@资产名 或 https://…', list: listId, style: { flex: '1' } });
    const datalist = h('datalist', { id: listId },
      ...assets.map((item) => h('option', { value: '@' + String(item.name || '').trim() }, String(item.name || '') + ' · ' + String(item.src || '')))
    );
    const picker = h('div', { class: 'asset-picker hidden' });
    const toggleBtn = h('button', {
      class: 'small ghost',
      type: 'button',
      onclick: () => picker.classList.toggle('hidden')
    }, '从资产选择 (' + assets.length + ')');
    for (const item of assets) {
      const name = String(item.name || '').trim();
      picker.appendChild(h('button', {
        class: 'asset-pick',
        type: 'button',
        'data-name': name,
        title: name + ' · ' + String(item.src || ''),
        onclick: () => {
          input.value = '@' + name;
          record[field.key] = input.value;
          markDirty();
          picker.classList.add('hidden');
          drawPreview();
          input.focus();
        }
      }, artThumb(item), h('span', { class: 'asset-pick-name' }, name)));
    }
    if (!assets.length) picker.appendChild(h('span', { class: 'hint' }, '资产表还没有可选的图片/音频/视频/其他外链。'));
    const preview = h('div', { class: 'hint' });
    const drawPreview = () => {
      clear(preview);
      const raw = String(record[field.key] == null ? '' : record[field.key]).trim();
      const name = raw.startsWith('@') ? raw.slice(1).trim() : '';
      const item = name ? byName(name) : null;
      const missing = !!(name && !item);
      input.classList.toggle('bad', missing);
      for (const button of picker.querySelectorAll('[data-name]')) button.classList.toggle('on', button.dataset.name === name);
      if (!raw) return;
      const src = item ? String(item.src || '').trim() : (/^(https?:|data:)/i.test(raw) ? raw : '');
      if (!src) {
        preview.appendChild(h('span', { class: missing ? 'asset-missing' : 'hint' }, name ? '资产表里没有「' + name + '」' : '只预览 http(s) / data URL / @资产名'));
        return;
      }
      const type = item ? assetTypeOf(item) : 'image';
      if (type === 'audio') preview.appendChild(h('audio', { src, controls: true, style: { marginTop: '6px', width: '100%', maxWidth: '280px' } }));
      else if (type === 'video') preview.appendChild(h('video', { src, controls: true, style: { marginTop: '6px', maxWidth: '220px', maxHeight: '130px', borderRadius: '6px' } }));
      else preview.appendChild(h('img', { src, alt: '', style: { maxWidth: '180px', maxHeight: '110px', borderRadius: '6px', marginTop: '6px' } }));
      if (name) preview.appendChild(h('div', { class: 'hint mono', style: { wordBreak: 'break-all' } }, '→ ' + src));
    };
    input.addEventListener('input', () => { record[field.key] = input.value; drawPreview(); markDirty(); });
    drawPreview();
    return wrap(frag(h('div', { class: 'row' }, input, toggleBtn), datalist, picker, preview));
  }
  if (field.type === 'json') {
    let draft = value === undefined ? '' : JSON.stringify(value, null, 2);
    const ta = h('textarea', { class: 'json-str', rows: 4, spellcheck: 'false', value: draft });
    ta.addEventListener('input', () => {
      draft = ta.value;
      if (!draft.trim()) { record[field.key] = null; markDirty(); return; }
      try { record[field.key] = JSON.parse(draft); markDirty(); ta.style.borderColor = ''; }
      catch { ta.style.borderColor = 'var(--bad)'; }
    });
    return wrap(ta);
  }
  const input = h('input', { value: value == null ? '' : String(value) });
  input.addEventListener('input', () => { record[field.key] = input.value; markDirty(); });
  return wrap(input);
}
function renderSchemaSingletons(host) {
  const singletons = contentSingletons();
  if (!singletons.length) { host.appendChild(h('div', { class: 'empty' }, '这个 schema 没有 singleton；去「Schema」加一个。')); return; }
  if (!state.contentSingleton || !singletons.some((item) => item.id === state.contentSingleton)) state.contentSingleton = singletons[0].id;
  const list = h('div', { class: 'list', dataset: { scrollKey: 'content-singletons' } });
  const right = h('div', { class: 'card' });
  const drawDetail = () => {
    const view = $('#view');
    const viewTop = view ? view.scrollTop : 0;
    clear(right);
    const singleton = singletons.find((item) => item.id === state.contentSingleton);
    if (!singleton) return;
    const value = contentSingletonValue(singleton.id);
    const form = h('div', { class: 'form' });
    form.appendChild(h('div', { class: 'row', style: { marginBottom: '10px' } }, h('h3', { style: { margin: '0' } }, singleton.label || singleton.id), h('div', { class: 'spacer' }), h('span', { class: 'tag' }, singleton.id)));
    for (const field of schemaSingletonFields(singleton.id)) form.appendChild(schemaFieldInput(value, field));
    form.appendChild(h('div', { class: 'row', style: { marginTop: '16px' } }, h('div', { class: 'spacer' }), h('button', { class: 'primary small', onclick: (e) => saveSchemaData(e.currentTarget) }, '保存数据')));
    right.appendChild(form);
    if (view) view.scrollTop = viewTop;
  };
  const drawList = () => {
    const prevTop = list.scrollTop;
    clear(list);
    for (const item of singletons) {
      const present = state.contentData.singletons && state.contentData.singletons[item.id] !== undefined;
      list.appendChild(h('button', {
        type: 'button',
        class: 'list-item' + (item.id === state.contentSingleton ? ' active' : ''),
        onclick: () => { state.contentSingleton = item.id; drawList(); drawDetail(); }
      },
        h('span', { class: 'nm' }, item.label || item.id), h('span', { class: 'meta' }, present ? '已填' : (item.required ? '必填' : '空'))
      ));
    }
    list.scrollTop = prevTop;
  };
  drawList();
  drawDetail();
  host.appendChild(h('div', { class: 'content-grid' }, h('div', { class: 'card', style: { padding: '10px' } }, list), right));
}
const SCHEMA_FIELD_TYPES = ['text', 'longtext', 'number', 'boolean', 'select', 'multiselect', 'tags', 'list', 'ref', 'asset', 'color', 'json'];
function schemaTypes() { return Object.entries(state.contentSchema.types || {}).map(([id, type]) => ({ id, ...type })); }
function schemaTypeById(id) { return (state.contentSchema.types || {})[id] || null; }
function schemaTypeLabel(id) { const type = schemaTypeById(id); return type ? (type.label || id) : id; }
function schemaSingletonList() { return Object.entries(state.contentSchema.singletons || {}).map(([id, value]) => ({ id, ...value })); }
function uniqueFieldKey(fields) { let n = 1; const keys = new Set(fields.map((field) => field.key)); while (keys.has('field' + n)) n += 1; return 'field' + n; }
function emptyTypeCoverage() { return Object.keys(state.contentSchema.types || {}).length > 0; }
function ensureSchemaSelection() {
  const types = schemaTypes();
  if (!types.some((type) => type.id === state.schemaTypeSel)) state.schemaTypeSel = types[0]?.id || null;
  const collections = contentCollections();
  if (!collections.some((item) => item.id === state.schemaCollectionSel)) state.schemaCollectionSel = collections[0]?.id || null;
  const singletons = schemaSingletonList();
  if (!singletons.some((item) => item.id === state.schemaSingletonSel)) state.schemaSingletonSel = singletons[0]?.id || null;
}
function renderSchemaEditor(host) {
  ensureSchemaSelection();
  const tabs = [['types', '类型'], ['collections', '集合'], ['singletons', '单例'], ['json', 'JSON']];
  host.appendChild(h('div', { class: 'row wrap', style: { marginBottom: '10px' } },
    h('div', { class: 'subtabs' }, ...tabs.map(([id, label]) => h('button', { type: 'button', class: 'subtab' + (state.schemaTab === id ? ' active' : ''), onclick: () => { state.schemaTab = id; renderSchemaContent($('#view'), { preserveScroll: false }); } }, label))),
    h('div', { class: 'spacer' }),
    h('span', { class: 'hint' }, '字段、集合、单例都可以在这里增删；高级属性用字段详情。'),
    h('button', { class: 'primary small', onclick: (e) => saveSchema(e.currentTarget) }, '保存 Schema')
  ));
  const body = h('div');
  host.appendChild(body);
  if (state.schemaTab === 'types') renderSchemaTypes(body);
  else if (state.schemaTab === 'collections') renderSchemaCollections(body);
  else if (state.schemaTab === 'singletons') renderSchemaSingletonsEditor(body);
  else renderSchemaJSON(body);
}
function renderSchemaTypes(host) {
  const types = schemaTypes();
  const list = h('div', { class: 'list', dataset: { scrollKey: 'schema-types' } });
  for (const type of types) {
    const count = type.fields?.length || 0;
    list.appendChild(h('button', { class: 'list-item' + (type.id === state.schemaTypeSel ? ' active' : ''), onclick: () => { state.schemaTypeSel = type.id; renderContentTab(); } },
      h('span', { class: 'nm' }, type.label || type.id), h('span', { class: 'meta' }, count + ' 字段')
    ));
  }
  const left = h('div', { class: 'stack' },
    h('div', { class: 'card', style: { padding: '10px' } },
      h('div', { class: 'row', style: { marginBottom: '8px' } }, h('h3', { style: { margin: '0' } }, '类型'), h('div', { class: 'spacer' }), h('button', { class: 'small', onclick: () => addSchemaType() }, '+ 类型')),
      list
    )
  );
  const right = h('div', { class: 'card' });
  const type = schemaTypeById(state.schemaTypeSel);
  if (!type) right.appendChild(h('div', { class: 'empty-card' }, '还没有类型；先加一个。'));
  else {
    const form = h('div', { class: 'form' });
    form.appendChild(h('div', { class: 'f2' },
      schemaLabelField('类型名', type.label || '', (value) => { type.label = value; markDirty(); }),
      schemaLabelField('继承（逗号分隔）', [].concat(type.extends || []).join(', '), (value) => { const arr = value.split(',').map((x) => x.trim()).filter(Boolean); if (arr.length) type.extends = arr; else delete type.extends; markDirty(); })
    ));
    form.appendChild(h('div', { class: 'row wrap', style: { marginTop: '4px' } },
      h('button', { class: 'small ghost', onclick: () => openJsonEditor('分组 groups', type.groups || [], (value) => { if (Array.isArray(value)) type.groups = value; else delete type.groups; markDirty(); renderContentTab(); }) }, '分组 JSON'),
      h('button', { class: 'small ghost', onclick: () => openJsonEditor('字段组 fieldSets', type.fieldSets || [], (value) => { if (Array.isArray(value)) type.fieldSets = value; else delete type.fieldSets; markDirty(); renderContentTab(); }) }, '字段组 JSON'),
      h('div', { class: 'spacer' }),
      h('button', { class: 'danger small', onclick: () => deleteSchemaType(type.id) }, '删除类型')
    ));
    type.fields = Array.isArray(type.fields) ? type.fields : [];
    form.appendChild(h('h3', { style: { marginTop: '14px' } }, '字段'));
    form.appendChild(schemaFieldTable(type.fields));
    right.appendChild(form);
  }
  host.appendChild(h('div', { class: 'content-grid' }, left, right));
}
function addSchemaType() {
  state.contentSchema.types = state.contentSchema.types || {};
  let n = 1; while (state.contentSchema.types['type' + n]) n += 1;
  const id = 'type' + n;
  state.contentSchema.types[id] = { label: '新类型', fields: [] };
  state.schemaTypeSel = id;
  markDirty(); renderContentTab();
}
function deleteSchemaType(id) {
  const used = contentCollections().filter((item) => item.type === id);
  if (used.length) { toast('还有集合在使用这个类型：' + used.map((item) => item.label || item.id).join('、'), true); return; }
  if (!confirm('删除类型「' + schemaTypeLabel(id) + '」？')) return;
  delete state.contentSchema.types[id];
  state.schemaTypeSel = null;
  markDirty(); renderContentTab();
}
function schemaLabelField(label, value, setter) {
  return h('div', { class: 'field' }, h('label', {}, label), h('input', { value: value == null ? '' : String(value), oninput: (event) => setter(event.target.value) }));
}
function schemaFieldTable(fields) {
  const wrap = h('div');
  const table = h('table', { class: 'table' },
    h('thead', {}, h('tr', {}, ['key', '类型', '显示名', '必填', '选项 / 引用', ''].map((label) => h('th', {}, label))))
  );
  const tbody = h('tbody');
  for (const [index, field] of fields.entries()) {
    const options = field.options && !Array.isArray(field.options) ? String(field.options) : (Array.isArray(field.options) ? field.options.length + ' 项' : (field.vocabulary ? '词表 ' + field.vocabulary : '—'));
    const tagHint = field.vocabulary ? '词表 ' + field.vocabulary : (typeof field.options === 'string' ? '词表 ' + field.options : (Array.isArray(field.options) ? '标签 · ' + field.options.length + ' 建议' : '标签 · 自由'));
    const ref = field.type === 'ref' ? (field.to || '未设') + (field.multiple ? ' · 多选' : '') : '';
    tbody.appendChild(h('tr', {},
      h('td', {}, h('code', {}, field.key)),
      h('td', {}, field.type),
      h('td', {}, h('input', { value: field.label || '', oninput: (event) => { field.label = event.target.value; markDirty(); } })),
      h('td', {}, h('input', { type: 'checkbox', checked: field.required === true, onchange: (event) => { field.required = event.target.checked; markDirty(); } })),
      h('td', {}, h('span', { class: 'hint' }, ref || (field.type === 'tags' ? tagHint : options))),
      h('td', {},
        h('button', { class: 'small ghost', type: 'button', onclick: () => openSchemaFieldEditor(fields, index) }, '编辑'),
        h('button', { class: 'small ghost', type: 'button', title: '上移字段', 'aria-label': '上移字段', onclick: () => { if (index > 0) { [fields[index - 1], fields[index]] = [fields[index], fields[index - 1]]; markDirty(); renderContentTab(); } } }, '↑'),
        h('button', { class: 'small ghost', type: 'button', title: '下移字段', 'aria-label': '下移字段', onclick: () => { if (index < fields.length - 1) { [fields[index + 1], fields[index]] = [fields[index], fields[index + 1]]; markDirty(); renderContentTab(); } } }, '↓'),
        h('button', { class: 'danger small', type: 'button', title: '删除字段', 'aria-label': '删除字段', onclick: () => { if (confirm('删除字段「' + (field.label || field.key) + '」？记录里旧值不会自动删。')) { fields.splice(index, 1); markDirty(); renderContentTab(); } } }, '删')
      )
    ));
  }
  table.appendChild(tbody);
  wrap.appendChild(h('div', { class: 'row', style: { marginBottom: '8px' } }, h('button', { class: 'small', onclick: () => openSchemaFieldEditor(fields, -1) }, '+ 字段'), h('div', { class: 'spacer' }), h('span', { class: 'hint' }, fields.length + ' 个字段')));
  wrap.appendChild(h('div', { class: 'card', style: { overflow: 'auto', padding: '6px' } }, table));
  return wrap;
}
function openSchemaFieldEditor(fields, index) {
  const existing = index >= 0 ? fields[index] : null;
  const draft = existing ? schemaClone(existing) : { key: uniqueFieldKey(fields), label: '新字段', type: 'text' };
  const form = h('div', { class: 'form' });
  const entry = (label, input, hint) => h('div', { class: 'field' }, h('label', {}, label), input, hint ? h('div', { class: 'hint' }, hint) : null);
  const key = h('input', { value: draft.key || '', class: 'mono' });
  const label = h('input', { value: draft.label || '' });
  const type = h('select', {}, ...SCHEMA_FIELD_TYPES.map((item) => h('option', { value: item, selected: draft.type === item }, item)));
  const required = h('input', { type: 'checkbox', checked: draft.required === true });
  const unique = h('input', { type: 'checkbox', checked: draft.unique === true });
  const group = h('input', { value: draft.group || '' });
  const help = h('input', { value: draft.help || '' });
  const options = h('textarea', { rows: 3, value: Array.isArray(draft.options) ? draft.options.map((item) => typeof item === 'string' ? item : item.value).join('\n') : '' });
  const vocabulary = h('input', { value: draft.vocabulary || '' });
  const to = h('input', { value: draft.to || '', placeholder: 'worlds' });
  const multiple = h('input', { type: 'checkbox', checked: draft.multiple === true });
  const itemType = h('select', {}, ...['text', 'number'].map((item) => h('option', { value: item, selected: (draft.itemType || 'text') === item }, item)));
  const min = h('input', { type: 'number', value: draft.min ?? '' });
  const max = h('input', { type: 'number', value: draft.max ?? '' });
  const maxLength = h('input', { type: 'number', value: draft.maxLength ?? '' });
  const minItems = h('input', { type: 'number', value: draft.minItems ?? '' });
  const maxItems = h('input', { type: 'number', value: draft.maxItems ?? '' });
  const defaultValue = h('textarea', { class: 'json-str', rows: 2, value: draft.default === undefined ? '' : JSON.stringify(draft.default) });
  form.appendChild(h('div', { class: 'f2' }, entry('key（唯一，不能是 id）', key, '改 key 不会自动迁移已有记录数据。'), entry('显示名', label)));
  form.appendChild(h('div', { class: 'f2' }, entry('类型', type), entry('分组', group)));
  form.appendChild(h('div', { class: 'row wrap', style: { gap: '14px' } },
    h('label', { class: 'checkline' }, required, '必填'),
    h('label', { class: 'checkline' }, unique, '唯一'),
    h('label', { class: 'checkline' }, multiple, 'ref 多选')
  ));
  form.appendChild(h('div', { class: 'f2' },
    entry('选项（每行一个；select / multiselect / tags 用）', options, 'select / multiselect 是白名单；tags 只是建议项。也可以改用词表名，填在右侧。'),
    entry('词表 vocabulary', vocabulary, '引用 schema.vocabularies 的名字；tags 可省略。')
  ));
  form.appendChild(h('div', { class: 'f3' },
    entry('ref 指向集合', to),
    entry('list 项类型', itemType),
    entry('text 最大长度', maxLength)
  ));
  form.appendChild(h('div', { class: 'f2' },
    entry('tags / list 最少项数', minItems, '只对 tags / list 生效；留空不限制。'),
    entry('tags / list 最多项数', maxItems)
  ));
  form.appendChild(h('div', { class: 'f3' }, entry('数字最小', min), entry('数字最大', max), entry('帮助文本', help)));
  form.appendChild(entry('默认值（JSON，可留空）', defaultValue, '字符串要带引号；对象和数组直接写 JSON。'));
  const save = h('button', { class: 'primary small', onclick: () => {
    const next = schemaClone(draft);
    const nextKey = key.value.trim();
    if (!nextKey || /\s/.test(nextKey) || nextKey === 'id') { toast('key 不能为空、不能含空白、不能是 id', true); return; }
    if (fields.some((field, i) => i !== index && field.key === nextKey)) { toast('key 重复：' + nextKey, true); return; }
    next.key = nextKey;
    next.label = label.value.trim() || nextKey;
    next.type = type.value;
    if (required.checked) next.required = true; else delete next.required;
    if (unique.checked) next.unique = true; else delete next.unique;
    if (group.value.trim()) next.group = group.value.trim(); else delete next.group;
    if (help.value.trim()) next.help = help.value.trim(); else delete next.help;
    if (vocabulary.value.trim()) next.vocabulary = vocabulary.value.trim(); else delete next.vocabulary;
    if (to.value.trim()) next.to = to.value.trim(); else delete next.to;
    if (multiple.checked) next.multiple = true; else delete next.multiple;
    if (type.value === 'list') next.itemType = itemType.value; else delete next.itemType;
    for (const [keyName, input] of [['min', min], ['max', max], ['maxLength', maxLength], ['minItems', minItems], ['maxItems', maxItems]]) {
      if (input.value === '') delete next[keyName]; else next[keyName] = Number(input.value);
    }
    if (type.value !== 'list' && type.value !== 'tags') {
      delete next.minItems;
      delete next.maxItems;
    }
    if (type.value === 'select' || type.value === 'multiselect' || type.value === 'tags') {
      const lines = options.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      if (lines.length) next.options = lines; else delete next.options;
    } else {
      delete next.options;
      delete next.vocabulary;
    }
    if (defaultValue.value.trim()) {
      try { next.default = JSON.parse(defaultValue.value); } catch (error) { toast('默认值不是合法 JSON：' + error.message, true); return; }
    } else delete next.default;
    if (index >= 0) fields[index] = next; else fields.push(next);
    markDirty(); closeModal(); renderContentTab();
  } }, '保存字段');
  openModal(frag(h('h2', { style: { margin: '0 0 8px', fontSize: '16px' } }, existing ? '编辑字段' : '新增字段'), form, h('div', { class: 'row', style: { marginTop: '10px' } }, h('div', { class: 'spacer' }), h('button', { class: 'small', onclick: closeModal }, '取消'), save)));
}
function openJsonEditor(title, value, onSave) {
  const ta = h('textarea', { class: 'code', style: { minHeight: '42vh' }, value: JSON.stringify(value ?? null, null, 2) });
  const save = h('button', { class: 'primary small', onclick: () => {
    let parsed;
    try { parsed = JSON.parse(ta.value); } catch (error) { toast('JSON 解析失败：' + error.message, true); return; }
    onSave(parsed); closeModal();
  } }, '保存');
  openModal(frag(h('h2', { style: { margin: '0 0 8px', fontSize: '16px' } }, title), ta, h('div', { class: 'row', style: { marginTop: '10px' } }, h('div', { class: 'spacer' }), h('button', { class: 'small', onclick: closeModal }, '取消'), save)));
}
function renderSchemaCollections(host) {
  const collections = contentCollections();
  const list = h('div', { class: 'list', dataset: { scrollKey: 'schema-collections' } });
  for (const item of collections) {
    list.appendChild(h('button', { class: 'list-item' + (item.id === state.schemaCollectionSel ? ' active' : ''), onclick: () => { state.schemaCollectionSel = item.id; renderContentTab(); } },
      h('span', { class: 'nm' }, item.label || item.id), h('span', { class: 'meta' }, contentRecords(item.id).length + ' 条')
    ));
  }
  const left = h('div', { class: 'card', style: { padding: '10px' } },
    h('div', { class: 'row', style: { marginBottom: '8px' } }, h('h3', { style: { margin: '0' } }, '集合'), h('div', { class: 'spacer' }), h('button', { class: 'small', onclick: () => addSchemaCollection() }, '+ 集合')),
    list
  );
  const right = h('div', { class: 'card' });
  const collection = contentCollections().find((item) => item.id === state.schemaCollectionSel);
  if (!collection) right.appendChild(h('div', { class: 'empty-card' }, '还没有集合；先加一个类型，再加集合。'));
  else {
    const fields = schemaCollectionFields(collection);
    const form = h('div', { class: 'form' });
    form.appendChild(h('div', { class: 'f2' },
      schemaLabelField('集合名', collection.label || '', (value) => { collection.label = value; markDirty(); }),
      h('div', { class: 'field' }, h('label', {}, '类型'), h('select', { onchange: (event) => { collection.type = event.target.value; markDirty(); renderContentTab(); } }, ...schemaTypes().map((type) => h('option', { value: type.id, selected: collection.type === type.id }, type.label || type.id))))
    ));
    form.appendChild(h('div', { class: 'f3' },
      schemaLabelField('idPrefix', collection.idPrefix || '', (value) => { collection.idPrefix = value; markDirty(); }),
      schemaLabelField('最小条数', collection.min ?? '', (value) => { if (value === '') delete collection.min; else collection.min = Number(value); markDirty(); }),
      schemaLabelField('最大条数', collection.max ?? '', (value) => { if (value === '') delete collection.max; else collection.max = Number(value); markDirty(); })
    ));
    const fieldKeys = fields.map((field) => field.key);
    form.appendChild(h('div', { class: 'f3' },
      h('div', { class: 'field' }, h('label', {}, '标题字段'), h('select', { onchange: (event) => { if (event.target.value) collection.titleField = event.target.value; else delete collection.titleField; markDirty(); } }, h('option', { value: '' }, '—'), ...fieldKeys.map((key) => h('option', { value: key, selected: collection.titleField === key }, key)))),
      h('div', { class: 'field' }, h('label', {}, '副标题字段'), h('select', { onchange: (event) => { if (event.target.value) collection.subtitleField = event.target.value; else delete collection.subtitleField; markDirty(); } }, h('option', { value: '' }, '—'), ...fieldKeys.map((key) => h('option', { value: key, selected: collection.subtitleField === key }, key)))),
      h('div', { class: 'field' }, h('label', {}, '图片字段'), h('select', { onchange: (event) => { if (event.target.value) collection.imageField = event.target.value; else delete collection.imageField; markDirty(); } }, h('option', { value: '' }, '—'), ...fieldKeys.map((key) => h('option', { value: key, selected: collection.imageField === key }, key))))
    ));
    form.appendChild(h('div', { class: 'f3' },
      h('div', { class: 'field' }, h('label', {}, 'primary 字段'), h('select', { onchange: (event) => { const value = event.target.value; collection.primary = value ? { field: value, value: collection.primary?.value || '' } : undefined; if (!value) delete collection.primary; markDirty(); renderContentTab(); } }, h('option', { value: '' }, '—'), ...fieldKeys.map((key) => h('option', { value: key, selected: collection.primary?.field === key }, key)))),
      schemaLabelField('primary 值', collection.primary?.value || '', (value) => { if (!collection.primary) return; if (value === '') delete collection.primary.value; else collection.primary.value = value; markDirty(); }),
      h('div', { class: 'field' }, h('label', {}, '默认值 / 预设'), h('div', { class: 'row wrap' },
        h('button', { class: 'small ghost', onclick: () => openJsonEditor('集合 defaults', collection.defaults || {}, (value) => { if (value && typeof value === 'object' && !Array.isArray(value)) collection.defaults = value; else delete collection.defaults; markDirty(); renderContentTab(); }) }, 'defaults'),
        h('button', { class: 'small ghost', onclick: () => openJsonEditor('集合 presets', collection.presets || {}, (value) => { if (value && typeof value === 'object' && !Array.isArray(value)) collection.presets = value; else delete collection.presets; markDirty(); renderContentTab(); }) }, 'presets')
      ))
    ));
    form.appendChild(h('div', { class: 'row wrap', style: { marginTop: '10px' } },
      h('span', { class: 'hint' }, '字段由类型「' + schemaTypeLabel(collection.type) + '」决定，共 ' + fields.length + ' 个。'),
      h('div', { class: 'spacer' }),
      h('button', { class: 'danger small', onclick: () => deleteSchemaCollection(collection) }, '删除集合')
    ));
    right.appendChild(form);
  }
  host.appendChild(h('div', { class: 'content-grid' }, left, right));
}
function addSchemaCollection() {
  const type = schemaTypes()[0];
  if (!type) { toast('先加一个类型', true); return; }
  state.contentSchema.collections = state.contentSchema.collections || {};
  let n = 1; while (state.contentSchema.collections['collection' + n]) n += 1;
  const id = 'collection' + n;
  state.contentSchema.collections[id] = { label: '新集合', type: type.id, idPrefix: 'item' };
  state.schemaCollectionSel = id;
  markDirty(); renderContentTab();
}
function deleteSchemaCollection(collection) {
  const count = contentRecords(collection.id).length;
  if (!confirm('删除集合「' + (collection.label || collection.id) + '」' + (count ? '，同时删除 ' + count + ' 条记录' : '') + '？')) return;
  delete state.contentSchema.collections[collection.id];
  if (state.contentData.collections) delete state.contentData.collections[collection.id];
  state.schemaCollectionSel = null;
  markDirty(); renderContentTab();
}
function renderSchemaSingletonsEditor(host) {
  const singletons = schemaSingletonList();
  const list = h('div', { class: 'list', dataset: { scrollKey: 'schema-singletons' } });
  for (const item of singletons) {
    list.appendChild(h('button', { class: 'list-item' + (item.id === state.schemaSingletonSel ? ' active' : ''), onclick: () => { state.schemaSingletonSel = item.id; renderContentTab(); } },
      h('span', { class: 'nm' }, item.label || item.id), h('span', { class: 'meta' }, item.required ? '必填' : '')
    ));
  }
  const left = h('div', { class: 'card', style: { padding: '10px' } },
    h('div', { class: 'row', style: { marginBottom: '8px' } }, h('h3', { style: { margin: '0' } }, '单例'), h('div', { class: 'spacer' }), h('button', { class: 'small', onclick: () => addSchemaSingleton() }, '+ 单例')),
    list
  );
  const right = h('div', { class: 'card' });
  const singleton = (state.contentSchema.singletons || {})[state.schemaSingletonSel];
  if (!singleton) right.appendChild(h('div', { class: 'empty-card' }, '还没有单例；说明、规则这类只存一份的文档放这里。'));
  else {
    singleton.fields = Array.isArray(singleton.fields) ? singleton.fields : [];
    const form = h('div', { class: 'form' });
    form.appendChild(h('div', { class: 'f2' },
      schemaLabelField('显示名', singleton.label || '', (value) => { singleton.label = value; markDirty(); }),
      h('label', { class: 'checkline', style: { alignSelf: 'end', paddingBottom: '9px' } }, h('input', { type: 'checkbox', checked: singleton.required === true, onchange: (event) => { singleton.required = event.target.checked; markDirty(); } }), '必填')
    ));
    form.appendChild(h('div', { class: 'f2' },
      schemaLabelField('字段组（逗号分隔）', [].concat(singleton.fieldSets || []).join(', '), (value) => { const arr = value.split(',').map((x) => x.trim()).filter(Boolean); if (arr.length) singleton.fieldSets = arr; else delete singleton.fieldSets; markDirty(); }),
      h('div', { class: 'field' }, h('label', {}, '默认值'), h('button', { class: 'small ghost', onclick: () => openJsonEditor('单例 defaults', singleton.defaults || {}, (value) => { if (value && typeof value === 'object' && !Array.isArray(value)) singleton.defaults = value; else delete singleton.defaults; markDirty(); renderContentTab(); }) }, '编辑 defaults'))
    ));
    form.appendChild(h('h3', { style: { marginTop: '14px' } }, '字段'));
    form.appendChild(schemaFieldTable(singleton.fields));
    form.appendChild(h('div', { class: 'row', style: { marginTop: '10px' } }, h('div', { class: 'spacer' }), h('button', { class: 'danger small', onclick: () => deleteSchemaSingleton(state.schemaSingletonSel) }, '删除单例')));
    right.appendChild(form);
  }
  host.appendChild(h('div', { class: 'content-grid' }, left, right));
}
function addSchemaSingleton() {
  state.contentSchema.singletons = state.contentSchema.singletons || {};
  let n = 1; while (state.contentSchema.singletons['singleton' + n]) n += 1;
  const id = 'singleton' + n;
  state.contentSchema.singletons[id] = { label: '新单例', fields: [] };
  state.schemaSingletonSel = id;
  markDirty(); renderContentTab();
}
function deleteSchemaSingleton(id) {
  if (!confirm('删除单例「' + id + '」和它的数据？')) return;
  delete state.contentSchema.singletons[id];
  if (state.contentData.singletons) delete state.contentData.singletons[id];
  state.schemaSingletonSel = null;
  markDirty(); renderContentTab();
}
function renderSchemaViews(host) {
  const views = Object.entries(state.contentSchema.views || {}).map(([name, rel]) => ({ name, rel }));
  if (!views.length) {
    host.appendChild(h('div', { class: 'empty' }, '这个 schema 没有 views。先在「Schema」的 JSON 里加 views，或从 templates/content/views-example 复制一份。'));
    return;
  }
  if (!views.some((view) => view.name === state.contentView)) {
    state.contentView = views[0].name;
    state.contentViewText = null;
    state.contentViewDirty = false;
  }
  const view = views.find((item) => item.name === state.contentView);
  const list = h('div', { class: 'list', dataset: { scrollKey: 'content-views' } });
  for (const item of views) {
    const injects = (state.contentSchema.inject || []).filter((entry) => entry.view === item.name).map((entry) => entry.rule);
    list.appendChild(h('button', { type: 'button', class: 'list-item' + (item.name === state.contentView ? ' active' : ''), onclick: () => { state.contentView = item.name; state.contentViewText = null; state.contentViewDirty = false; renderSchemaContent($('#view')); } },
      h('span', { class: 'nm' }, item.name), h('span', { class: 'meta' }, injects.length ? injects.join(', ') : '未注入')
    ));
  }
  const left = h('div', { class: 'card', style: { padding: '10px' } },
    h('div', { class: 'row', style: { marginBottom: '8px' } }, h('h3', { style: { margin: '0' } }, '视图'), h('div', { class: 'spacer' }), h('button', { class: 'small ghost', onclick: () => { state.contentViewText = null; renderSchemaContent($('#view')); } }, '刷新')),
    list
  );
  const injects = (state.contentSchema.inject || []).filter((entry) => entry.view === view.name);
  const right = h('div', { class: 'card' });
  right.appendChild(h('div', { class: 'row wrap', style: { marginBottom: '8px' } },
    h('h3', { style: { margin: '0' } }, view.name),
    h('span', { class: 'tag mono' }, 'src/' + view.rel),
    h('div', { class: 'spacer' }),
    h('span', { class: 'hint' }, injects.length ? '注入：' + injects.map((entry) => entry.rule).join('、') : '没有 inject 引用这个视图')
  ));
  const ta = h('textarea', { class: 'code', spellcheck: 'false', value: state.contentViewText === null ? '正在读取…' : state.contentViewText });
  ta.addEventListener('input', () => { state.contentViewText = ta.value; state.contentViewDirty = true; markDirty(); });
  const save = h('button', { class: 'primary small', onclick: async (e) => {
    const button = e.currentTarget;
    busy(button, true, '保存中…');
    try {
      if (state.contentViewText === null) { toast('视图还没读完', true); return; }
      await api('/mmd/api/project/' + state.slug + '/file', { method: 'POST', body: { path: 'src/' + view.rel, content: state.contentViewText } });
      state.contentViewDirty = false;
      markDirty(false);
      toast('视图已保存；重新构建后生效');
    } catch (error) { toast(error.message, true); showError('视图保存失败', error.message); }
    finally { busy(button, false); }
  } }, '保存视图');
  right.appendChild(h('div', { class: 'row', style: { marginBottom: '6px' } }, h('span', { class: 'hint' }, '这是项目自己的渲染代码；保存后执行 mmd_build / 预览才会生效。'), h('div', { class: 'spacer' }), save));
  right.appendChild(ta);
  host.appendChild(h('div', { class: 'content-grid' }, left, right));
  if (state.contentViewText === null) {
    const slug = state.slug;
    const seq = state.viewSeq;
    api('/mmd/api/project/' + encodeURIComponent(slug) + '/file?path=' + encodeURIComponent('src/' + view.rel))
      .then((file) => {
        if (state.slug !== slug || state.contentView !== view.name || state.tab !== 'content' || seq !== state.viewSeq) return;
        state.contentViewText = file.content;
        if (ta.isConnected) ta.value = file.content;
        else renderSchemaContent($('#view'));
      })
      .catch((error) => {
        if (state.slug !== slug || state.contentView !== view.name || state.tab !== 'content' || seq !== state.viewSeq) return;
        state.contentViewText = '';
        toast('读取视图失败：' + error.message, true);
        if (ta.isConnected) ta.value = '';
        else renderSchemaContent($('#view'));
      });
  }
}
function renderSchemaJSON(host) {
  let text = JSON.stringify(state.contentSchema, null, 2);
  const ta = h('textarea', { class: 'code', spellcheck: 'false', value: text });
  ta.addEventListener('input', () => { text = ta.value; markDirty(); });
  const save = h('button', { class: 'primary small', onclick: async (e) => {
    const button = e.currentTarget;
    let schema;
    try { schema = JSON.parse(text); } catch (error) { toast('JSON 解析失败：' + error.message, true); return; }
    await saveSchema(button, schema);
  } }, '解析并保存');
  host.appendChild(h('div', { class: 'row', style: { marginBottom: '8px' } }, h('span', { class: 'hint' }, '整份 content.schema.json。表单页覆盖不到的属性在这里改。'), h('div', { class: 'spacer' }), save));
  host.appendChild(ta);
}
async function saveSchema(btn, schemaOverride) {
  const schema = schemaOverride || state.contentSchema;
  const scroll = captureScroll($('#view'));
  const prevTa = $('#view textarea.code');
  const taTop = prevTa ? prevTa.scrollTop : 0;
  busy(btn, true, '保存中…');
  try {
    const result = await api('/mmd/api/project/' + state.slug + '/content-schema', { method: 'POST', body: { schema } });
    state.contentSchema = schema;
    markDirty(false);
    toast('Schema 已保存' + (result.dataProblems && result.dataProblems.length ? '；现有数据有 ' + result.dataProblems.length + ' 个待修问题' : ''));
    if (result.dataProblems && result.dataProblems.length) showError('Schema 已保存，但数据需要修', result.dataProblems.join('\n'));
    try {
      const info = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/content');
      state.contentSchema = info.schema;
      state.contentData = info.data;
      state.contentSummary = info.summary;
    } catch {
      state.contentData = null; state.contentSummary = null;
    }
    await renderContentTab();
    restoreScroll(scroll, $('#view'));
    const nextTa = $('#view textarea.code');
    if (nextTa) nextTa.scrollTop = taTop;
  } catch (error) { toast(error.message, true); showError('Schema 保存失败', error.message); }
  finally { busy(btn, false); }
}
function renderSchemaRaw(host) {
  let text = JSON.stringify(state.contentData, null, 2);
  const ta = h('textarea', { class: 'code', spellcheck: 'false', value: text });
  ta.addEventListener('input', () => { text = ta.value; markDirty(); });
  const save = h('button', { class: 'primary small', onclick: async (e) => {
    const button = e.currentTarget;
    let data
    try { data = JSON.parse(text) } catch (err) { toast('JSON 解析失败：' + err.message, true); return; }
    if (!guardMissingAssetRefs(data)) return;
    const scroll = captureScroll($('#view'));
    const taTop = ta.scrollTop;
    busy(button, true, '保存中…');
    try {
      const saved = await api('/mmd/api/project/' + state.slug + '/content', { method: 'POST', body: { data } });
      if (saved && saved.content) {
        state.contentSchema = saved.content.schema;
        state.contentData = saved.content.data;
        state.contentSummary = saved.content.summary;
      } else {
        state.contentData = data;
      }
      markDirty(false);
      toast('内容数据已保存');
      renderSchemaContent($('#view'));
      restoreScroll(scroll, $('#view'));
      const nextTa = $('#view textarea.code');
      if (nextTa) nextTa.scrollTop = taTop;
    } catch (err) { toast(err.message, true); showError('内容数据校验失败', err.message); }
    finally { busy(button, false); }
  } }, '解析并保存');
  host.appendChild(h('div', { class: 'row', style: { marginBottom: '8px' } }, h('span', { class: 'hint' }, '整份内容数据。保存前服务端按 schema 校验。'), h('div', { class: 'spacer' }), save));
  host.appendChild(ta);
}
function guardMissingAssetRefs(data) {
  const problems = missingAssetRefs(data);
  if (!problems.length) return true;
  toast(problems[0], true);
  showError('保存前检查未通过', problems.join('\n'));
  return false;
}
async function saveSchemaData(btn) {
  if (!state.contentData) return;
  if (!guardMissingAssetRefs(state.contentData)) return;
  const scroll = captureScroll($('#view'));
  busy(btn, true, '保存中…');
  try {
    const saved = await api('/mmd/api/project/' + state.slug + '/content', { method: 'POST', body: { data: state.contentData } });
    markDirty(false);
    if (saved && saved.content) {
      state.contentSchema = saved.content.schema;
      state.contentData = saved.content.data;
      state.contentSummary = saved.content.summary;
      toast('内容数据已保存');
      renderSchemaContent($('#view'));
      restoreScroll(scroll, $('#view'));
    } else {
      state.contentSchema = null; state.contentData = null; state.contentSummary = null;
      toast('内容数据已保存');
      await renderContentTab();
      restoreScroll(scroll, $('#view'));
    }
  } catch (e) { toast('保存失败', true); showError('内容数据校验失败', e.message); }
  finally { busy(btn, false); }
}


export { renderContentTab };
