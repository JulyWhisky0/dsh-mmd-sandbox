import {
  $, state, app, EMBED, AUTH_TOKEN, TEXT_RE, isWritableFile, h, append, frag, clear, captureScroll, restoreScroll, bytes, fmtTime, ruleCountText, toast, readErrorText, anyPending, setPending, syncActionButtons, pendingLine, setViewBusy, beginViewWork, viewWorkCurrent, endViewWork, viewActions, viewState, projectErrorView, focusables, activeDialog, trapDialogFocus, markDirty, guardDirty, api, errorText, problemRows, busy, showError, openModal, closeModal
} from './core.js';

// ---------- assets ----------
const ASSET_TYPE_LABELS = { image: '图片', audio: '音频', video: '视频', other: '其他' };
const ASSET_TYPES = ['image', 'audio', 'video', 'other'];
function assetTypeOf(item) {
  const type = item && item.type;
  if (ASSET_TYPE_LABELS[type]) return type;
  const s = String(item && item.src || '');
  if (/^data:image\//i.test(s)) return 'image';
  if (/^data:audio\//i.test(s)) return 'audio';
  if (/^data:video\//i.test(s)) return 'video';
  const ext = (s.split(/[?#]/)[0].match(/\.[a-z0-9]+$/i) || [''])[0].toLowerCase();
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif', '.bmp'].includes(ext)) return 'image';
  if (['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac'].includes(ext)) return 'audio';
  if (['.mp4', '.webm', '.mov', '.m4v'].includes(ext)) return 'video';
  return 'other';
}
function isRemoteAsset(src) {
  return /^https?:\/\/[^\s]+$/i.test(src) || /^data:(image|audio|video)\//i.test(src);
}
async function renderAssetsTab() {
  const seq = beginViewWork();
  if (!state.artwork) viewState('loading', '正在读取资产…');
  try {
    const art = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/artwork');
    if (!viewWorkCurrent(seq)) return;
    state.artwork = art.items || [];
    state.artworkGroups = art.groups || [];
    renderAssets($('#view'));
  } catch (e) {
    if (!viewWorkCurrent(seq)) return;
    viewState('error', '读取资产失败', readErrorText(e), [
      { label: '重试', class: 'primary small', onClick: () => { state.artwork = null; renderAssetsTab(); } },
      { label: '返回概览', class: 'ghost small', onClick: () => app.switchTab('overview', true) }
    ]);
  } finally { endViewWork(seq); }
}
function artThumb(item) {
  const type = assetTypeOf(item);
  const s = String(item && item.src || '');
  const icon = (ch) => h('div', { class: 'art-thumb', style: { display: 'grid', placeItems: 'center', fontSize: '18px' } }, ch);
  if (type === 'audio') return icon('♫');
  if (type === 'video') return icon('▶');
  if (type === 'image') return h('img', { class: 'art-thumb', src: s, alt: '', loading: 'lazy' });
  return icon('▤');
}
function openArtworkItem(item) {
  const type = assetTypeOf(item);
  const src = String(item.src || '');
  const content = h('div');
  if (type === 'image') content.appendChild(h('img', { src, style: { maxWidth: '74vw', maxHeight: '72vh', borderRadius: '8px', background: '#0b0c0f' } }));
  else if (type === 'video') content.appendChild(h('video', { src, controls: true, autoplay: true, style: { maxWidth: '74vw', maxHeight: '72vh', borderRadius: '8px' } }));
  else if (type === 'audio') content.appendChild(h('audio', { src, controls: true, autoplay: true, style: { width: '460px' } }));
  else content.appendChild(h('div', { class: 'hint' }, '该类型不内嵌预览；用「新窗口打开」查看。'));
  openModal(frag(
    h('div', { class: 'row', style: { marginBottom: '10px' } },
      h('h2', { style: { margin: '0', fontSize: '15px' } }, item.name || '(未命名)'),
      h('span', { class: 'tag' }, ASSET_TYPE_LABELS[type]),
      h('div', { class: 'spacer' }),
      h('a', { class: 'tag', href: src, target: '_blank', rel: 'noopener noreferrer' }, '新窗口打开')
    ),
    h('div', { class: 'hint mono', style: { marginBottom: '10px', wordBreak: 'break-all' } }, src),
    content
  ));
}
const ASSET_TAG_SUGGESTIONS = ['立绘', '场景', '道具', '界面', '音乐', '音效', '视频', '背景'];
function copyAssetRef(text, label) {
  const done = () => toast('已复制 ' + label + '：' + text);
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(text).then(done).catch(() => {
      try {
        const ta = h('textarea', { value: text, style: { position: 'fixed', opacity: '0' } });
        document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
        done();
      } catch { toast('复制失败，请手动复制：' + text, true); }
    });
    return;
  }
  try {
    const ta = h('textarea', { value: text, style: { position: 'fixed', opacity: '0' } });
    document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    done();
  } catch { toast('复制失败，请手动复制：' + text, true); }
}
function parseAssetTags(raw) {
  const seen = new Set();
  const out = [];
  for (const part of String(raw || '').split(/[\s,，、;；]+/)) {
    const t = part.trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}
async function persistArtwork(nextItems, nextGroups, msg) {
  try {
    const saved = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/artwork', {
      method: 'POST',
      body: { items: nextItems, groups: nextGroups }
    });
    if (saved.artwork) {
      state.artwork = saved.artwork.items || [];
      state.artworkGroups = saved.artwork.groups || [];
    } else {
      state.artwork = nextItems;
      state.artworkGroups = nextGroups;
    }
    if (state.summary) state.summary.artworkCount = state.artwork.length;
    renderAssets($('#view'));
    toast(msg || '资产表已保存');
    return true;
  } catch (e) {
    toast('资产表保存失败：' + e.message, true);
    await renderAssetsTab();
    return false;
  }
}
async function setAssetAsPublishCover(item, btn) {
  if (!item || !item.name) return;
  if (btn) busy(btn, true, '设置中…');
  try {
    const res = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/publish', {
      method: 'POST',
      body: { cover: '@' + item.name }
    });
    if (res.publish) {
      state.publish = res.publish;
      state.publishValidation = res.validation || null;
      state.publishSheet = res.sheet || '';
      if (state.summary) state.summary.publish = res.publish;
    }
    toast('已将 @' + item.name + ' 设为发布封面（预览背景同步生效）');
  } catch (e) {
    toast('设为封面失败：' + e.message, true);
  } finally { if (btn) busy(btn, false); }
}
function openAssetTagsModal(index) {
  const item = (state.artwork || [])[index];
  if (!item) return;
  let draft = Array.isArray(item.tags) ? item.tags.slice() : [];
  const known = new Set(ASSET_TAG_SUGGESTIONS);
  for (const x of state.artwork || []) {
    for (const t of Array.isArray(x.tags) ? x.tags : []) known.add(String(t));
  }
  const chipsHost = h('div', { class: 'chips', style: { marginTop: '8px' } });
  const suggestHost = h('div', { class: 'chips', style: { marginTop: '6px' } });
  const draw = () => {
    clear(chipsHost);
    if (!draft.length) chipsHost.appendChild(h('span', { class: 'hint' }, '暂无标签'));
    for (const t of draft) {
      chipsHost.appendChild(h('span', { class: 'chip on' }, t, h('button', {
        type: 'button',
        title: '移除标签',
        onclick: () => { draft = draft.filter((v) => v !== t); draw(); }
      }, '×')));
    }
    clear(suggestHost);
    for (const t of known) {
      if (draft.includes(t)) continue;
      suggestHost.appendChild(h('button', {
        class: 'chip',
        type: 'button',
        onclick: () => { draft = [...draft, t]; draw(); }
      }, '+ ' + t));
    }
  };
  const customInput = h('input', { placeholder: '输入自定义标签，回车或点添加…', style: { flex: '1' } });
  const addCustom = () => {
    const parsed = parseAssetTags(customInput.value);
    if (!parsed.length) return;
    for (const t of parsed) {
      if (!draft.includes(t)) draft.push(t);
      known.add(t);
    }
    customInput.value = '';
    draw();
  };
  customInput.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); addCustom(); } });
  draw();
  openModal(frag(
    h('h2', { style: { margin: '0 0 6px', fontSize: '15px' } }, '管理标签 · ' + (item.name || '(未命名)')),
    h('div', { class: 'hint' }, '标签用于资产筛选与默认分组；不直接写入导出卡包。'),
    h('div', { style: { marginTop: '10px', fontSize: '11.5px', color: 'var(--muted)' } }, '当前标签'),
    chipsHost,
    h('div', { style: { marginTop: '12px', fontSize: '11.5px', color: 'var(--muted)' } }, '快速添加建议标签'),
    suggestHost,
    h('div', { class: 'row', style: { marginTop: '12px' } },
      customInput,
      h('button', { class: 'small', type: 'button', onclick: addCustom }, '+ 添加')
    ),
    h('div', { class: 'row', style: { marginTop: '16px', justifyContent: 'flex-end' } },
      h('button', { class: 'small ghost', type: 'button', onclick: closeModal }, '取消'),
      h('button', { class: 'small primary', type: 'button', onclick: async (ev) => {
        busy(ev.currentTarget, true, '保存中…');
        const next = (state.artwork || []).slice();
        const updated = { ...item };
        if (draft.length) updated.tags = draft.slice();
        else delete updated.tags;
        next[index] = updated;
        closeModal();
        await persistArtwork(next, state.artworkGroups || [], '标签已保存');
      } }, '保存标签')
    )
  ), '管理资产标签');
}
function openAssetEditModal(index) {
  const item = (state.artwork || [])[index];
  if (!item) return;
  const oldName = String(item.name || '');
  const nameInput = h('input', { value: oldName, placeholder: '唯一资产名，如 邻居 / BGM' });
  const srcInput = h('input', { value: String(item.src || ''), placeholder: 'https://… 或 data:image/…' });
  const typeSelect = h('select', {},
    h('option', { value: '', selected: !item.type }, '自动判断（当前：' + ASSET_TYPE_LABELS[assetTypeOf(item)] + '）'),
    h('option', { value: 'image', selected: item.type === 'image' }, '图片'),
    h('option', { value: 'audio', selected: item.type === 'audio' }, '音频'),
    h('option', { value: 'video', selected: item.type === 'video' }, '视频'),
    h('option', { value: 'other', selected: item.type === 'other' }, '其他')
  );
  const noteInput = h('input', { value: String(item.note || ''), placeholder: '可选备注，如 角色立绘-常服 / 深夜场景背景' });
  const tagsInput = h('input', { value: Array.isArray(item.tags) ? item.tags.join(' ') : '', placeholder: '多个标签用空格或逗号分隔' });
  const save = async (ev) => {
    const name = nameInput.value.trim();
    const src = srcInput.value.trim();
    if (!name || !src) { toast('资产名和外链地址都要填', true); return; }
    if ((state.artwork || []).some((x, i) => i !== index && x.name === name)) {
      toast('资产名重复：' + name, true); return;
    }
    if (!isRemoteAsset(src)) { toast('只接受 http(s) 外链或 data:image/audio/video URL', true); return; }
    busy(ev.currentTarget, true, '保存中…');
    const nextItem = { ...item, name, src };
    if (typeSelect.value) nextItem.type = typeSelect.value;
    else delete nextItem.type;
    const note = noteInput.value.trim();
    if (note) nextItem.note = note;
    else delete nextItem.note;
    const tags = parseAssetTags(tagsInput.value);
    if (tags.length) nextItem.tags = tags;
    else delete nextItem.tags;
    const nextItems = (state.artwork || []).slice();
    nextItems[index] = nextItem;
    let nextGroups = (state.artworkGroups || []).slice();
    if (name !== oldName && nextGroups.length) {
      nextGroups = nextGroups.map((g) => ({
        ...g,
        items: Array.isArray(g.items) ? g.items.map((n) => (n === oldName ? name : n)) : [],
        default: g.default === oldName ? name : g.default
      }));
    }
    closeModal();
    await persistArtwork(nextItems, nextGroups, '资产已更新');
  };
  openModal(frag(
    h('h2', { style: { margin: '0 0 10px', fontSize: '15px' } }, '编辑资产'),
    h('div', { class: 'field' }, h('label', {}, '资产名 *'), nameInput),
    h('div', { class: 'field', style: { marginTop: '10px' } }, h('label', {}, '外链地址 *'), srcInput),
    h('div', { class: 'g2', style: { marginTop: '10px' } },
      h('div', { class: 'field' }, h('label', {}, '类型'), typeSelect),
      h('div', { class: 'field' }, h('label', {}, '标签（空格/逗号分隔）'), tagsInput)
    ),
    h('div', { class: 'field', style: { marginTop: '10px' } }, h('label', {}, '备注说明'), noteInput),
    h('div', { class: 'hint', style: { marginTop: '8px' } }, '改名时会自动同步更新显式资产组里的同名引用；内容库与规则里的 @旧名 请按需检查。'),
    h('div', { class: 'row', style: { marginTop: '16px', justifyContent: 'flex-end' } },
      h('button', { class: 'small ghost', type: 'button', onclick: closeModal }, '取消'),
      h('button', { class: 'small primary', type: 'button', onclick: save }, '保存修改')
    )
  ), '编辑资产');
}
function openBatchImportModal() {
  const ta = h('textarea', {
    rows: 9,
    placeholder: '每行一条，支持空格 / Tab / 逗号分隔：\n\n立绘-常服 https://example.com/char.png 角色默认立绘\n夜晚街道, https://example.com/street.webp, 场景图\n主界面BGM\thttps://example.com/bgm.mp3\t循环背景音',
    style: { width: '100%', fontFamily: 'var(--mono)', fontSize: '12px', marginTop: '8px' }
  });
  const commonTagsInput = h('input', { placeholder: '统一附加标签（可选，空格/逗号分隔，如 立绘）' });
  const run = async (ev) => {
    const lines = ta.value.split(/\r?\n/);
    const commonTags = parseAssetTags(commonTagsInput.value);
    const existing = new Set((state.artwork || []).map((x) => x.name));
    const added = [];
    const skipped = [];
    lines.forEach((raw, idx) => {
      const line = raw.trim();
      if (!line || line.startsWith('#') || line.startsWith('//')) return;
      let parts;
      if (line.includes('\t')) parts = line.split('\t').map((s) => s.trim()).filter(Boolean);
      else if (/[，,]/.test(line)) parts = line.split(/[，,]/).map((s) => s.trim()).filter(Boolean);
      else {
        const m = line.match(/^(\S+)\s+(\S+)(?:\s+([\s\S]+))?$/);
        parts = m ? [m[1], m[2], (m[3] || '').trim()].filter(Boolean) : [line];
      }
      if (parts.length < 2) { skipped.push('第 ' + (idx + 1) + ' 行格式不足（需“名字 外链”）'); return; }
      const [name, src, note] = parts;
      if (existing.has(name)) { skipped.push('第 ' + (idx + 1) + ' 行重名已跳过：' + name); return; }
      if (!isRemoteAsset(src)) { skipped.push('第 ' + (idx + 1) + ' 行链接无效：' + name); return; }
      existing.add(name);
      const item = { name, src };
      if (note) item.note = note;
      if (commonTags.length) item.tags = commonTags.slice();
      added.push(item);
    });
    if (!added.length) {
      toast(skipped.length ? skipped[0] : '没有可导入的有效行', true);
      return;
    }
    busy(ev.currentTarget, true, '导入中…');
    closeModal();
    const msg = '已导入 ' + added.length + ' 条资产' + (skipped.length ? '（跳过 ' + skipped.length + ' 行）' : '');
    await persistArtwork([...(state.artwork || []), ...added], state.artworkGroups || [], msg);
  };
  openModal(frag(
    h('h2', { style: { margin: '0 0 6px', fontSize: '15px' } }, '批量粘贴导入资产'),
    h('div', { class: 'hint' }, '每行一条，格式为「资产名 外链 [备注]」（支持空格、逗号或 Tab 分隔）；只接受 http(s) 或 data:image/audio/video URL，自动跳过重名行。'),
    ta,
    h('div', { class: 'field', style: { marginTop: '10px' } },
      h('label', {}, '为本批导入统一打标签（可选）'),
      commonTagsInput
    ),
    h('div', { class: 'row', style: { marginTop: '14px', justifyContent: 'flex-end' } },
      h('button', { class: 'small ghost', type: 'button', onclick: closeModal }, '取消'),
      h('button', { class: 'small primary', type: 'button', onclick: run }, '开始导入')
    )
  ), '批量粘贴导入');
}
function assetAddCard() {
  const nameInput = h('input', { placeholder: '例：邻居 / 主界面BGM / 夜空背景', 'aria-label': '新资产名字' });
  const urlInput = h('input', { placeholder: 'https://… 或 data:image/…', 'aria-label': '新资产外链地址' });
  const typeInput = h('select', { title: '文件类型', 'aria-label': '新资产类型' },
    h('option', { value: '' }, '自动判断'),
    h('option', { value: 'image' }, '图片'),
    h('option', { value: 'audio' }, '音频'),
    h('option', { value: 'video' }, '视频'),
    h('option', { value: 'other' }, '其他')
  );
  const noteInput = h('input', { placeholder: '可选备注，如 角色常服立绘 / 走廊场景', 'aria-label': '新资产备注' });
  const tagsInput = h('input', { placeholder: '初始标签（空格或逗号分隔），如 立绘 角色', 'aria-label': '新资产标签' });
  const submit = async (ev) => {
    const btn = ev && ev.currentTarget && ev.currentTarget.tagName === 'BUTTON' ? ev.currentTarget : addBtn;
    const name = nameInput.value.trim();
    const src = urlInput.value.trim();
    if (!name || !src) { toast('资产名和外链地址都要填', true); (name ? urlInput : nameInput).focus(); return; }
    if ((state.artwork || []).some((x) => x.name === name)) { toast('资产名重复：' + name, true); nameInput.focus(); return; }
    if (!isRemoteAsset(src)) { toast('只接受 http(s) 外链或 data:image/audio/video URL', true); urlInput.focus(); return; }
    const item = { name, src };
    if (typeInput.value) item.type = typeInput.value;
    const note = noteInput.value.trim();
    if (note) item.note = note;
    const tags = parseAssetTags(tagsInput.value);
    if (tags.length) item.tags = tags;
    busy(btn, true, '添加中…');
    await persistArtwork([...(state.artwork || []), item], state.artworkGroups || [], '已添加资产：' + name);
  };
  const addBtn = h('button', { class: 'primary', type: 'button', onclick: submit }, '+ 添加资产');
  const moreRow = h('div', { class: 'asset-add-row2' + (state.assetAddExpanded ? '' : ' hidden') },
    h('div', { class: 'field' }, h('label', {}, '备注说明'), noteInput),
    h('div', { class: 'field' }, h('label', {}, '初始标签（空格/逗号分隔）'), tagsInput),
    h('div', { class: 'field' }, h('label', {}, '类型'), typeInput)
  );
  const moreBtn = h('button', {
    class: 'ghost',
    type: 'button',
    onclick: () => {
      state.assetAddExpanded = !state.assetAddExpanded;
      moreRow.classList.toggle('hidden', !state.assetAddExpanded);
      moreBtn.textContent = state.assetAddExpanded ? '收起选项' : '备注/标签…';
    }
  }, state.assetAddExpanded ? '收起选项' : '备注/标签…');
  for (const inp of [nameInput, urlInput, noteInput, tagsInput]) {
    inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); submit(); } });
  }
  return h('div', { class: 'card asset-add-card' },
    h('div', { class: 'asset-add-compact' },
      nameInput,
      urlInput,
      moreBtn,
      addBtn
    ),
    moreRow
  );
}
function assetActionButtons(item, index, type) {
  const name = item.name || '';
  const remove = async () => {
    if (!window.confirm('确定删除资产「' + name + '」吗？（显式资产组里如有引用将一并移除）')) return;
    const nextItems = (state.artwork || []).filter((_, i) => i !== index);
    const nextGroups = (state.artworkGroups || []).map((g) => {
      const members = Array.isArray(g.items) ? g.items.filter((n) => n !== name) : [];
      return { ...g, items: members, default: members.includes(g.default) ? g.default : (members[0] || '') };
    }).filter((g) => g.items.length > 0);
    await persistArtwork(nextItems, nextGroups, '已删除资产：' + name);
  };
  return frag(
    h('button', { class: 'ghost', type: 'button', title: '复制内容库引用 @' + name, onclick: () => copyAssetRef('@' + name, '内容引用') }, '@名'),
    h('button', { class: 'ghost', type: 'button', title: '复制构建占位符 {{asset:' + name + '}}', onclick: () => copyAssetRef('{{asset:' + name + '}}', '占位符') }, '{{}}'),
    type === 'image' ? h('button', { class: 'ghost', type: 'button', title: '将此图设为发布封面与预览背景', onclick: (ev) => setAssetAsPublishCover(item, ev.currentTarget) }, '设为封面') : null,
    h('button', { class: 'ghost', type: 'button', title: '编辑名称、外链、备注与标签', onclick: () => openAssetEditModal(index) }, '编辑'),
    h('button', { class: 'danger', type: 'button', title: '删除这条资产', onclick: remove }, '删除')
  );
}
function assetTagStrip(item, index) {
  const tags = Array.isArray(item.tags) ? item.tags : [];
  const removeTag = async (tag) => {
    const next = (state.artwork || []).slice();
    const updated = { ...item };
    const rest = tags.filter((t) => t !== tag);
    if (rest.length) updated.tags = rest;
    else delete updated.tags;
    next[index] = updated;
    await persistArtwork(next, state.artworkGroups || [], '已移除标签：' + tag);
  };
  return h('div', { class: 'asset-card-tags' },
    tags.map((t) => h('span', { class: 'chip on' }, String(t), h('button', {
      type: 'button',
      title: '移除标签 ' + t,
      onclick: () => removeTag(t)
    }, '×'))),
    h('button', { class: 'chip', type: 'button', title: '添加或管理标签', onclick: () => openAssetTagsModal(index) }, '+ 标签')
  );
}
function assetCardElement(item, index) {
  const type = assetTypeOf(item);
  const src = String(item.src || '');
  let media;
  if (type === 'image') {
    const img = h('img', { src, alt: item.name || '', loading: 'lazy', referrerpolicy: 'no-referrer' });
    img.addEventListener('error', () => {
      img.style.display = 'none';
      if (!media.querySelector('.asset-img-err')) {
        media.appendChild(h('div', { class: 'hint asset-img-err', style: { padding: '8px', textAlign: 'center' } }, '外链图片未加载（点此查看链接）'));
      }
    });
    media = h('div', { class: 'asset-card-media', title: '点击放大预览', onclick: () => openArtworkItem(item) },
      img,
      h('span', { class: 'asset-card-badge' }, ASSET_TYPE_LABELS[type])
    );
  } else if (type === 'audio') {
    media = h('div', { class: 'asset-card-media audio-box' },
      h('div', { class: 'row', style: { width: '100%' } },
        h('span', { style: { fontSize: '18px' } }, '♫'),
        h('span', { class: 'hint' }, '音频外链 · 可直接试听'),
        h('div', { class: 'spacer' }),
        h('span', { class: 'tag' }, ASSET_TYPE_LABELS[type])
      ),
      h('audio', { src, controls: true, preload: 'none' })
    );
  } else {
    media = h('div', { class: 'asset-card-media', title: '点击查看预览', onclick: () => openArtworkItem(item) },
      h('div', { style: { fontSize: '30px', opacity: '.72' } }, type === 'video' ? '▶' : '▤'),
      h('span', { class: 'asset-card-badge' }, ASSET_TYPE_LABELS[type])
    );
  }
  return h('div', { class: 'asset-card' },
    media,
    h('div', { class: 'asset-card-body' },
      h('div', { class: 'asset-card-title', title: item.name || '' }, item.name || '(未命名)'),
      h('div', { class: 'asset-card-note', title: (item.note ? item.note + '\n' : '') + src }, item.note || src),
      assetTagStrip(item, index),
      h('div', { class: 'asset-card-actions' }, assetActionButtons(item, index, type))
    )
  );
}
function assetListRowElement(item, index) {
  const type = assetTypeOf(item);
  const src = String(item.src || '');
  return h('div', { class: 'asset-list-row' },
    h('div', { style: { cursor: 'pointer' }, title: '点击预览', onclick: () => openArtworkItem(item) }, artThumb(item)),
    h('div', { class: 'asset-list-main' },
      h('div', { class: 'row', style: { gap: '6px' } },
        h('strong', { style: { fontSize: '13px' } }, item.name || '(未命名)'),
        h('span', { class: 'tag' }, ASSET_TYPE_LABELS[type]),
        item.note ? h('span', { class: 'hint' }, item.note) : null
      ),
      h('div', { class: 'asset-list-url', title: src }, src),
      h('div', { style: { marginTop: '4px' } }, assetTagStrip(item, index))
    ),
    h('div', { class: 'row', style: { gap: '5px', flexWrap: 'wrap' } },
      h('button', { class: 'small ghost', type: 'button', onclick: () => openArtworkItem(item) }, '预览'),
      assetActionButtons(item, index, type)
    )
  );
}
function assetBrowserSection() {
  const items = state.artwork || [];
  const counts = { all: items.length, image: 0, audio: 0, video: 0, other: 0 };
  const allTags = new Set();
  let untaggedCount = 0;
  const indexed = items.map((item, index) => {
    const type = assetTypeOf(item);
    counts[type] = (counts[type] || 0) + 1;
    const tags = Array.isArray(item.tags) ? item.tags.map((t) => String(t)) : [];
    if (!tags.length) untaggedCount += 1;
    for (const t of tags) allTags.add(t);
    return { item, index, type, tags };
  });

  const host = h('div');
  const resultsHost = h('div');
  const countLabel = h('span', { class: 'hint' });

  const drawResults = () => {
    clear(resultsHost);
    const q = (state.assetQuery || '').trim().toLowerCase();
    const typeFilter = state.assetTypeFilter || 'all';
    const tagFilter = state.assetTagFilter || '';
    const filtered = indexed.filter(({ item, type, tags }) => {
      if (typeFilter !== 'all' && type !== typeFilter) return false;
      if (tagFilter === '__untagged__' && tags.length > 0) return false;
      if (tagFilter && tagFilter !== '__untagged__' && !tags.includes(tagFilter)) return false;
      if (q) {
        const hay = [item.name, item.note, item.src, ...tags].filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const isFiltered = typeFilter !== 'all' || !!tagFilter || !!q;
    countLabel.textContent = isFiltered
      ? ('匹配 ' + filtered.length + ' / 共 ' + items.length + ' 条')
      : ('共 ' + items.length + ' 条资产');
    if (!items.length) {
      resultsHost.appendChild(h('div', { class: 'card', style: { marginTop: '12px', textAlign: 'center', padding: '28px 16px' } },
        h('div', { style: { fontSize: '14px', fontWeight: '600', marginBottom: '6px' } }, '还没有外链资产'),
        h('div', { class: 'hint' }, '在上方「添加新资产」填入资产名和 http(s) 外链即可添加，或点右上角「批量粘贴导入」一次导入多条。')
      ));
      return;
    }
    if (!filtered.length) {
      resultsHost.appendChild(h('div', { class: 'card', style: { marginTop: '12px', textAlign: 'center', padding: '24px 16px' } },
        h('div', { class: 'hint', style: { marginBottom: '10px' } }, '当前筛选条件下没有匹配的资产。'),
        h('button', { class: 'small', type: 'button', onclick: () => {
          state.assetTypeFilter = 'all'; state.assetTagFilter = ''; state.assetQuery = '';
          renderAssets($('#view'));
        } }, '重置筛选')
      ));
      return;
    }
    if (state.assetView === 'list') {
      const list = h('div', { class: 'asset-list' });
      for (const row of filtered) list.appendChild(assetListRowElement(row.item, row.index));
      resultsHost.appendChild(list);
    } else {
      const grid = h('div', { class: 'asset-cards' });
      for (const row of filtered) grid.appendChild(assetCardElement(row.item, row.index));
      resultsHost.appendChild(grid);
    }
  };

  const typeSeg = h('div', { class: 'subtabs' });
  const typeDefs = [['all', '全部'], ['image', '图片'], ['audio', '音频'], ['video', '视频'], ['other', '其他']];
  const typeButtons = [];
  for (const [key, label] of typeDefs) {
    if (key !== 'all' && counts[key] === 0 && state.assetTypeFilter !== key) continue;
    const btn = h('button', {
      class: (state.assetTypeFilter === key ? 'active' : ''),
      type: 'button',
      onclick: () => {
        state.assetTypeFilter = key;
        for (const [k, b] of typeButtons) b.classList.toggle('active', k === key);
        drawResults();
      }
    }, label + ' (' + counts[key] + ')');
    typeButtons.push([key, btn]);
    typeSeg.appendChild(btn);
  }

  const searchInput = h('input', {
    type: 'search',
    value: state.assetQuery || '',
    placeholder: '搜索名字 / 备注 / 标签 / 链接…',
    'aria-label': '搜索资产',
    oninput: (ev) => { state.assetQuery = ev.target.value; drawResults(); }
  });

  const tagSelect = h('select', {
    'aria-label': '按标签筛选',
    onchange: (ev) => { state.assetTagFilter = ev.target.value; drawResults(); }
  },
    h('option', { value: '', selected: !state.assetTagFilter }, '全部标签'),
    [...allTags].sort().map((t) => h('option', { value: t, selected: state.assetTagFilter === t }, '标签：' + t)),
    untaggedCount ? h('option', { value: '__untagged__', selected: state.assetTagFilter === '__untagged__' }, '未打标签 (' + untaggedCount + ')') : null
  );

  const viewSeg = h('div', { class: 'subtabs' });
  const gridBtn = h('button', {
    class: state.assetView !== 'list' ? 'active' : '',
    type: 'button',
    onclick: () => {
      state.assetView = 'grid';
      gridBtn.classList.add('active'); listBtn.classList.remove('active');
      drawResults();
    }
  }, '网格');
  const listBtn = h('button', {
    class: state.assetView === 'list' ? 'active' : '',
    type: 'button',
    onclick: () => {
      state.assetView = 'list';
      listBtn.classList.add('active'); gridBtn.classList.remove('active');
      drawResults();
    }
  }, '列表');
  viewSeg.appendChild(gridBtn);
  viewSeg.appendChild(listBtn);

  host.appendChild(h('div', { class: 'asset-filter-bar' },
    typeSeg,
    searchInput,
    tagSelect,
    countLabel,
    viewSeg
  ));
  host.appendChild(resultsHost);
  drawResults();
  return host;
}
async function saveAssetGroups(groups, btn) {
  if (btn) busy(btn, true, '保存中…');
  try {
    const saved = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/artwork-groups', {
      method: 'POST',
      body: { groups }
    });
    if (saved.artwork) {
      state.artwork = saved.artwork.items || [];
      state.artworkGroups = saved.artwork.groups || [];
    } else if (Array.isArray(saved.groups)) {
      state.artworkGroups = saved.groups;
    }
    renderAssets($('#view'));
    toast('资产组已保存');
  } catch (e) {
    toast('资产组保存失败：' + e.message, true);
    showError('资产组保存失败', readErrorText(e));
  } finally { if (btn) busy(btn, false); }
}
function assetGroupsCard() {
  const items = state.artwork || [];
  const groups = (state.artworkGroups || []).map((g) => ({
    key: String(g.key || ''),
    label: String(g.label || g.key || ''),
    items: Array.isArray(g.items) ? g.items.slice() : [],
    default: String(g.default || (Array.isArray(g.items) && g.items[0]) || '')
  }));
  const itemNames = items.map((x) => x.name).filter(Boolean);
  const saveGroupsBtn = h('button', { class: 'small primary', type: 'button', onclick: (e) => saveAssetGroups(groups, e.currentTarget) }, '保存资产组');
  const card = h('div', { class: 'card' },
    h('div', { class: 'row wrap' },
      h('h3', { style: { margin: '0' } }, '显式资产组（groups）'),
      h('div', { class: 'spacer' }),
      h('span', { class: 'hint' }, groups.length + ' 组 · 供内容视图按有序分组读取与设置默认项'),
      itemNames.length ? saveGroupsBtn : null
    )
  );
  if (!itemNames.length) {
    card.appendChild(h('div', { class: 'hint', style: { marginTop: '8px' } }, '先在「资产库」添加至少 1 条资产，即可编排有序资产组。'));
    return card;
  }
  const listHost = h('div', { style: { marginTop: '8px' } });
  const drawList = () => {
    clear(listHost);
    if (!groups.length) {
      listHost.appendChild(h('div', { class: 'hint' }, '当前还没有显式资产组（不配置时按资产标签顺序自动分组）。在下方新建组可固定成员顺序与默认项。'));
      return;
    }
    groups.forEach((group, gi) => {
      const keyInput = h('input', {
        value: group.key, placeholder: 'key（唯一标识）', style: { width: '130px' },
        oninput: (ev) => { group.key = ev.target.value.trim(); }
      });
      const labelInput = h('input', {
        value: group.label, placeholder: '显示名 label', style: { width: '140px' },
        oninput: (ev) => { group.label = ev.target.value; }
      });
      const defSel = h('select', {
        title: '默认资产',
        onchange: (ev) => { group.default = ev.target.value; }
      }, group.items.map((name) => h('option', { value: name, selected: name === group.default }, '默认：' + name)));
      const membersHost = h('div', { class: 'group-members' });
      group.items.forEach((name, mi) => {
        membersHost.appendChild(h('span', { class: 'group-member' },
          name,
          mi > 0 ? h('button', { type: 'button', title: '前移', onclick: () => {
            const tmp = group.items[mi - 1]; group.items[mi - 1] = group.items[mi]; group.items[mi] = tmp;
            drawList();
          } }, '←') : null,
          mi < group.items.length - 1 ? h('button', { type: 'button', title: '后移', onclick: () => {
            const tmp = group.items[mi + 1]; group.items[mi + 1] = group.items[mi]; group.items[mi] = tmp;
            drawList();
          } }, '→') : null,
          h('button', { type: 'button', title: '移出本组', onclick: () => {
            if (group.items.length <= 1) { toast('每个资产组至少保留 1 条资产；不需要请删除整组', true); return; }
            group.items.splice(mi, 1);
            if (!group.items.includes(group.default)) group.default = group.items[0] || '';
            drawList();
          } }, '×')
        ));
      });
      const remaining = itemNames.filter((n) => !group.items.includes(n));
      if (remaining.length) {
        const addSel = h('select', { style: { padding: '3px 7px', fontSize: '11px' } },
          h('option', { value: '' }, '+ 加入资产…'),
          remaining.map((n) => h('option', { value: n }, n))
        );
        addSel.addEventListener('change', () => {
          if (!addSel.value) return;
          group.items.push(addSel.value);
          if (!group.default) group.default = addSel.value;
          drawList();
        });
        membersHost.appendChild(addSel);
      }
      listHost.appendChild(h('div', { class: 'group-item' },
        h('div', { class: 'group-item-head' },
          keyInput, labelInput, defSel,
          h('div', { class: 'spacer' }),
          h('button', { class: 'small danger', type: 'button', onclick: () => { groups.splice(gi, 1); drawList(); } }, '删除组')
        ),
        membersHost
      ));
    });
  };
  drawList();
  card.appendChild(listHost);

  const newKey = h('input', { placeholder: '新组 key，如 portraits / bg' });
  const newLabel = h('input', { placeholder: '显示名，如 主角立绘' });
  const firstSel = h('select', {}, itemNames.map((n) => h('option', { value: n }, '首个资产：' + n)));
  const addGroupBtn = h('button', { class: 'small', type: 'button', onclick: () => {
    const key = newKey.value.trim();
    if (!key) { toast('请填写资产组 key', true); return; }
    if (groups.some((g) => g.key === key)) { toast('资产组 key 重复：' + key, true); return; }
    const first = firstSel.value || itemNames[0];
    groups.push({ key, label: newLabel.value.trim() || key, items: [first], default: first });
    newKey.value = ''; newLabel.value = '';
    drawList();
    toast('已添加到列表，点「保存资产组」生效');
  } }, '+ 新建资产组');
  card.appendChild(h('div', { class: 'art-form' }, newKey, newLabel, firstSel, addGroupBtn));
  return card;
}
function renderAssets(view, opts = {}) {
  const scroll = opts.preserveScroll === false ? null : captureScroll(view);
  clear(view);
  const items = state.artwork || [];
  const groups = state.artworkGroups || [];
  const section = state.assetSection === 'groups' ? 'groups' : 'items';
  const wrap = h('div', { class: 'page-wide' });
  wrap.appendChild(h('div', { class: 'row wrap', style: { marginBottom: '14px' } },
    h('div', { class: 'subtabs' },
      h('button', {
        class: section === 'items' ? 'active' : '',
        type: 'button',
        onclick: () => { state.assetSection = 'items'; renderAssets($('#view'), { preserveScroll: false }); }
      }, '资产库 (' + items.length + ')'),
      h('button', {
        class: section === 'groups' ? 'active' : '',
        type: 'button',
        onclick: () => { state.assetSection = 'groups'; renderAssets($('#view'), { preserveScroll: false }); }
      }, '显式资产组 (' + groups.length + ')')
    ),
    h('div', { class: 'spacer' }),
    section === 'items' ? h('button', { class: 'small', type: 'button', onclick: openBatchImportModal }, '批量粘贴导入') : null,
    h('button', { class: 'small ghost', type: 'button', onclick: async () => { state.artwork = null; await renderAssetsTab(); } }, '刷新')
  ));
  if (section === 'groups') {
    wrap.appendChild(assetGroupsCard());
    view.appendChild(wrap);
    if (scroll) restoreScroll(scroll, view); else view.scrollTop = 0;
    return;
  }
  wrap.appendChild(assetAddCard());
  wrap.appendChild(assetBrowserSection());
  view.appendChild(wrap);
  if (scroll) restoreScroll(scroll, view); else view.scrollTop = 0;
}


export {
  ASSET_TYPE_LABELS, ASSET_TYPES, assetTypeOf, isRemoteAsset, artThumb, openArtworkItem,
  renderAssetsTab, renderAssets
};
