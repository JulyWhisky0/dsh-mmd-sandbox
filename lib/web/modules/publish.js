import {
  $, state, app, EMBED, AUTH_TOKEN, TEXT_RE, isWritableFile, h, append, frag, clear, captureScroll, restoreScroll, bytes, fmtTime, ruleCountText, toast, readErrorText, anyPending, setPending, syncActionButtons, pendingLine, setViewBusy, beginViewWork, viewWorkCurrent, endViewWork, viewActions, viewState, projectErrorView, focusables, activeDialog, trapDialogFocus, markDirty, guardDirty, api, errorText, problemRows, busy, showError, openModal, closeModal
} from './core.js';
import { assetTypeOf } from './assets.js';

// ---------- publish (标题 / 简介 / 分区 / 标签 + 首页卡片预览) ----------
const LOCAL_COVER_RE = /^src\/cover\.(png|jpe?g|webp|gif|avif)$/i;
function resolvePublishCoverUrl(cover) {
  const raw = String(cover || '').trim().replace(/\\/g, '/');
  if (!raw) return '';
  if (LOCAL_COVER_RE.test(raw)) {
    const qs = [];
    if (state.root) qs.push('root=' + encodeURIComponent(state.root));
    if (AUTH_TOKEN) qs.push('token=' + encodeURIComponent(AUTH_TOKEN));
    qs.push('t=' + (state.coverStamp || Date.now()));
    return '/mmd/api/project/' + encodeURIComponent(state.slug) + '/cover?' + qs.join('&');
  }
  if (raw.startsWith('@')) {
    const name = raw.slice(1).trim();
    const found = (state.artwork || []).find((x) => x && x.name === name);
    return found ? String(found.src || '') : '';
  }
  if (/^https?:\/\/[^\s]+$/i.test(raw) || /^data:image\//i.test(raw)) return raw;
  return '';
}
function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取本地图片失败'));
    reader.readAsDataURL(file);
  });
}
async function uploadLocalCoverFile(file, btn, onDone) {
  if (!file) return;
  if (file.size > 12 * 1024 * 1024) { toast('封面图片不能超过 12 MB', true); return; }
  if (btn) busy(btn, true, '上传中…');
  try {
    const dataUrl = await readFileAsDataUrl(file);
    const res = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/cover', {
      method: 'POST',
      body: { filename: file.name || 'cover.png', dataUrl }
    });
    state.coverStamp = Date.now();
    state.publish = {
      title: res.publish.title || '',
      intro: res.publish.intro || '',
      partitions: Array.isArray(res.publish.partitions) ? res.publish.partitions.slice() : [],
      tags: Array.isArray(res.publish.tags) ? res.publish.tags.slice() : [],
      origin: res.publish.origin || 'original',
      cover: res.publish.cover || '',
      openings: Array.isArray(res.publish.openings) ? res.publish.openings.slice() : []
    };
    state.publishValidation = res.validation;
    state.publishMetrics = res.publishMetrics;
    state.publishSheet = res.sheet || '';
    if (state.summary) state.summary.publish = res.publish;
    toast('已上传本地封面：' + res.cover + '（' + bytes(res.coverBytes) + '）');
    if (typeof onDone === 'function') onDone(res);
  } catch (e) {
    toast('上传封面失败：' + e.message, true);
    showError('上传封面失败', readErrorText(e));
  } finally { if (btn) busy(btn, false); }
}
function buildClientPublishSheet(d, catalog) {
  const origins = (catalog && catalog.origins) || [
    { id: 'original', label: '原创' }, { id: 'repost', label: '转载' }, { id: 'adapted', label: '授权改编' }
  ];
  const originLabel = (origins.find((o) => o.id === d.origin) || origins[0]).label;
  const parts = Array.isArray(d.partitions) ? d.partitions : [];
  const tags = Array.isArray(d.tags) ? d.tags : [];
  const openings = Array.isArray(d.openings) ? d.openings.map((x) => String(x || '').trim()).filter(Boolean) : [];
  const maxOpenings = (catalog && catalog.limits && catalog.limits.maxOpenings) || 5;
  const lines = [
    '【标题】(' + (d.title || '').length + '/140)',
    d.title || '（未填写）',
    '',
    '【简介】(' + (d.intro || '').length + '/140)',
    d.intro || '（未填写）',
    '',
    '【原创属性】' + originLabel,
    '【尺度模式】' + (parts.includes('SFW') ? 'SFW（仅 SFW 模式可见，不上默认首页）' : 'NSFW（平台默认）'),
    '【分区】' + (parts.length ? parts.join(' / ') : '（未选择）'),
    '【自定义标签】' + (tags.length ? tags.map((t) => '#' + t).join(' ') : '（无）'),
    '',
    '【开场选项】(' + openings.length + '/' + maxOpenings + '，平台编辑页「开场白 1..N」)'
  ];
  if (openings.length) openings.forEach((t, i) => lines.push((i + 1) + '. ' + t));
  else lines.push('（无）');
  return lines.join('\n');
}
async function renderPublishTab() {
  const seq = beginViewWork();
  viewState('loading', '正在读取发布信息…');
  try {
    const reqs = [api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/publish')];
    if (!state.artwork) reqs.push(api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/artwork').catch(() => null));
    const [res, art] = await Promise.all(reqs);
    if (!viewWorkCurrent(seq)) return;
    if (art) {
      state.artwork = art.items || [];
      state.artworkGroups = art.groups || [];
    }
    state.publish = {
      title: res.publish.title || '',
      intro: res.publish.intro || '',
      partitions: Array.isArray(res.publish.partitions) ? res.publish.partitions.slice() : [],
      tags: Array.isArray(res.publish.tags) ? res.publish.tags.slice() : [],
      origin: res.publish.origin || 'original',
      cover: res.publish.cover || '',
      openings: Array.isArray(res.publish.openings) ? res.publish.openings.slice() : []
    };
    state.publishCatalog = res.catalog;
    state.publishValidation = res.validation;
    state.publishMetrics = res.publishMetrics;
    state.publishSheet = res.sheet || '';
    state.publishDirty = false;
    drawPublish($('#view'), { preserveScroll: false });
  } catch (e) {
    if (!viewWorkCurrent(seq)) return;
    viewState('error', '读取发布信息失败', readErrorText(e), [
      { label: '重试', class: 'primary small', onClick: () => renderPublishTab() },
      { label: '返回概览', class: 'ghost small', onClick: () => app.switchTab('overview', true) }
    ]);
  } finally { endViewWork(seq); }
}
function drawPublish(view, opts = {}) {
  const scroll = opts.preserveScroll === false ? null : captureScroll(view);
  clear(view);
  const d = state.publish;
  const cat = state.publishCatalog || { limits: { title: 140, intro: 140, titleVisibleHint: 24, introVisibleHint: 46 }, sensitivePartitions: [], categories: [], origins: [], snippets: [] };
  const limits = cat.limits || { title: 140, intro: 140, titleVisibleHint: 24, introVisibleHint: 46 };
  const sensitiveSet = new Set(cat.sensitivePartitions || []);
  const origins = cat.origins && cat.origins.length ? cat.origins : [
    { id: 'original', label: '原创' }, { id: 'repost', label: '转载' }, { id: 'adapted', label: '授权改编' }
  ];

  const modePill = h('span', { class: 'pill' });
  const titleCounter = h('span', { class: 'count' });
  const introCounter = h('span', { class: 'count' });
  const banner = h('div', { class: 'publish-banner' });
  const previewCardHost = h('div', {});
  const previewHint = h('div', { class: 'hint', style: { textAlign: 'center' } });
  const selectedPartsHost = h('div', { class: 'chips', style: { marginTop: '8px' } });
  const tagsHost = h('div', { class: 'chips', style: { marginBottom: '8px' } });
  const validationHost = h('div', {});

  const updateLiveUI = () => {
    const tLen = (d.title || '').length;
    const iLen = (d.intro || '').length;
    const isSfw = (d.partitions || []).includes('SFW');

    modePill.className = 'pill ' + (isSfw ? 'warn' : 'ok');
    modePill.textContent = isSfw ? 'SFW（仅 SFW 模式可见）' : 'NSFW（平台默认首页）';

    titleCounter.textContent = tLen + ' / ' + limits.title + (tLen > limits.title ? ' · 超出上限' : tLen > limits.titleVisibleHint ? ' · 首页两行外折叠' : '');
    titleCounter.className = 'count' + (tLen > limits.title ? ' over' : tLen > limits.titleVisibleHint ? ' warn' : '');

    introCounter.textContent = iLen + ' / ' + limits.intro + (iLen > limits.intro ? ' · 超出上限' : iLen > limits.introVisibleHint ? ' · 首页三行外折叠' : '');
    introCounter.className = 'count' + (iLen > limits.intro ? ' over' : iLen > limits.introVisibleHint ? ' warn' : '');

    banner.className = 'publish-banner' + (isSfw ? ' sfw' : '');
    banner.textContent = isSfw
      ? '注意：已勾选 SFW 分区——该卡不会出现在平台默认首页推送，只有用户手动切换到 SFW 模式才可见。普通成人向请取消勾选 SFW。'
      : '平台规则：MMD 默认 NSFW 成人向，无需单独勾选成人标签；仅纯全年龄作品才勾选 SFW（选 SFW 将从默认首页移除）。涉及敏感题材请优先选对应敏感分区。';

    // Render MMD Homepage Card Preview (matches MMD homepage visual layout)
    clear(previewCardHost);
    const coverUrl = resolvePublishCoverUrl(d.cover);
    const originLabel = (origins.find((o) => o.id === d.origin) || origins[0]).label;
    const cardTitle = (d.title || '').trim() || (state.summary && state.summary.name) || state.slug || '未命名作品';
    const cardIntro = (d.intro || '').trim() || '【卖点/版本/特性】填写简介后这里实时展示首页三行截断效果…';
    const coverBox = h('div', {
      class: 'mmd-home-cover',
      title: '可拖拽本地图片到这里直接上传为封面',
      ondragover: (ev) => { ev.preventDefault(); ev.currentTarget.classList.add('drop-active'); },
      ondragleave: (ev) => { ev.currentTarget.classList.remove('drop-active'); },
      ondrop: (ev) => {
        ev.preventDefault();
        ev.currentTarget.classList.remove('drop-active');
        const file = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
        if (file) uploadLocalCoverFile(file, null, () => drawPublish(view));
      }
    },
      coverUrl
        ? h('img', { src: coverUrl, alt: cardTitle })
        : h('div', { class: 'mmd-home-cover-ph' }, cardTitle.slice(0, 2)),
      isSfw ? h('span', { class: 'mmd-home-sfw' }, 'SFW') : null,
      h('span', { class: 'mmd-home-origin' }, originLabel),
      h('div', { class: 'mmd-home-cover-meta' },
        h('span', {}, '💬 12.8K'),
        h('span', { class: 'dim' }, '作者预览')
      )
    );
    const pillsBox = h('div', { class: 'mmd-home-pills' });
    const shownParts = (d.partitions || []).length ? d.partitions : ['未选分区'];
    for (const p of shownParts) {
      const cls = 'mmd-home-pill' + (sensitiveSet.has(p) ? ' sensitive' : p === 'SFW' ? ' sfw' : '');
      pillsBox.appendChild(h('span', { class: cls }, p));
    }
    previewCardHost.appendChild(h('div', { class: 'mmd-home-card' },
      coverBox,
      h('div', { class: 'mmd-home-body' },
        h('div', { class: 'mmd-home-title', title: cardTitle }, cardTitle),
        h('div', { class: 'mmd-home-intro', title: cardIntro }, cardIntro),
        pillsBox,
        h('div', { class: 'mmd-home-foot' },
          h('span', {}, '9.9分'),
          h('span', { class: 'mmd-home-stars' }, '★★★★★'),
          h('span', { class: 'dim' }, '(预览)')
        )
      )
    ));
    previewHint.textContent = '标题 ' + tLen + '/140（首屏约 ' + limits.titleVisibleHint + ' 字）· 简介 ' + iLen + '/140（首屏约 ' + limits.introVisibleHint + ' 字）';

    // Render selected partitions summary
    clear(selectedPartsHost);
    if (!d.partitions.length) {
      selectedPartsHost.appendChild(h('span', { class: 'hint' }, '尚未选择分区（公开发布至少选 1 个官方分区）'));
    } else {
      for (const p of d.partitions) {
        const cls = 'chip on' + (sensitiveSet.has(p) ? ' sensitive' : p === 'SFW' ? ' sfw-chip' : '');
        selectedPartsHost.appendChild(h('span', { class: cls }, p, h('button', {
          type: 'button', title: '取消选择', 'aria-label': '移除分区 ' + p,
          onclick: () => togglePartition(p)
        }, '×')));
      }
    }

    // Update partition buttons state
    for (const btn of view.querySelectorAll('[data-partition]')) {
      btn.classList.toggle('on', d.partitions.includes(btn.dataset.partition));
    }

    // Render custom tags
    clear(tagsHost);
    if (!d.tags.length) {
      tagsHost.appendChild(h('span', { class: 'hint' }, '暂无自定义标签（可选补充，不替代官方分区）'));
    } else {
      for (const tag of d.tags) {
        tagsHost.appendChild(h('span', { class: 'chip on' }, '#' + tag, h('button', {
          type: 'button', title: '移除标签', 'aria-label': '移除标签 ' + tag,
          onclick: () => {
            d.tags = d.tags.filter((x) => x !== tag);
            state.publishDirty = true; markDirty();
            updateLiveUI();
          }
        }, '×')));
      }
    }

    // Render validation & publish metrics
    clear(validationHost);
    const pm = state.publishMetrics;
    if (pm) {
      const txOk = pm.fixedTransmissionChars >= 2000 && pm.fixedTransmissionChars <= 15000;
      const begOk = pm.beginningChars >= 200;
      validationHost.appendChild(h('div', { class: 'row wrap', style: { marginBottom: '8px' } },
        h('span', { class: 'pill ' + (txOk ? 'ok' : 'warn') }, '固定传输 ' + pm.fixedTransmissionChars + ' / 2000–15000'),
        h('span', { class: 'pill ' + (begOk ? 'ok' : 'warn') }, '开场白 ' + pm.beginningChars + ' / ≥200'),
        h('span', { class: 'pill ' + (tLen > 0 && tLen <= limits.title ? 'ok' : 'warn') }, '标题 ' + tLen + '/140'),
        h('span', { class: 'pill ' + (iLen > 0 && iLen <= limits.intro ? 'ok' : 'warn') }, '简介 ' + iLen + '/140')
      ));
    }
    const probs = (state.publishValidation && state.publishValidation.problems) || [];
    if (!probs.length) {
      validationHost.appendChild(h('div', { class: 'hint' }, '当前发布信息未检出合规错误或警告。点击「发布合规检查」可按公开投递标准做全量校验。'));
    } else {
      validationHost.appendChild(problemRows(probs, 30));
    }
  };

  const togglePartition = (name) => {
    if (d.partitions.includes(name)) d.partitions = d.partitions.filter((x) => x !== name);
    else d.partitions = [...d.partitions, name];
    state.publishDirty = true; markDirty();
    updateLiveUI();
  };

  const saveBtn = h('button', { class: 'primary small', type: 'button' }, '保存发布信息');
  const savePublish = async () => {
    if ((d.title || '').length > limits.title) { toast('标题超过 140 字符上限，请精简后再保存', true); return; }
    if ((d.intro || '').length > limits.intro) { toast('简介超过 140 字符上限，请精简后再保存', true); return; }
    busy(saveBtn, true, '保存中…');
    try {
      const res = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/publish', {
        method: 'POST',
        body: {
          title: d.title,
          intro: d.intro,
          partitions: d.partitions,
          tags: d.tags,
          origin: d.origin,
          cover: d.cover,
          openings: Array.isArray(d.openings) ? d.openings.map((x) => String(x || '').trim()).filter(Boolean) : []
        }
      });
      state.publish = {
        title: res.publish.title || '',
        intro: res.publish.intro || '',
        partitions: Array.isArray(res.publish.partitions) ? res.publish.partitions.slice() : [],
        tags: Array.isArray(res.publish.tags) ? res.publish.tags.slice() : [],
        origin: res.publish.origin || 'original',
        cover: res.publish.cover || '',
        openings: Array.isArray(res.publish.openings) ? res.publish.openings.slice() : []
      };
      state.publishValidation = res.validation;
      state.publishMetrics = res.publishMetrics;
      state.publishSheet = res.sheet || '';
      if (state.summary) state.summary.publish = res.publish;
      state.publishDirty = false;
      state.dirty = false;
      toast('已保存 src/publish.json');
      drawPublish(view);
    } catch (e) {
      toast('保存失败：' + e.message, true);
      showError('保存发布信息失败', readErrorText(e));
    } finally { busy(saveBtn, false); }
  };
  saveBtn.addEventListener('click', savePublish);
  state.saveAction = savePublish;

  const checkBtn = h('button', { class: 'small ghost', type: 'button' }, '发布合规检查');
  checkBtn.addEventListener('click', async () => {
    if (state.publishDirty) {
      toast('有未保存修改，先自动保存再检查…');
      await savePublish();
      if (state.publishDirty) return;
    }
    busy(checkBtn, true, '检查中…');
    try {
      const res = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/publish?check=1');
      state.publishValidation = { ok: res.ok, errors: res.errors, warnings: res.warnings, problems: res.problems || [] };
      state.publishMetrics = res.publishMetrics;
      state.publishSheet = res.sheet || '';
      updateLiveUI();
      toast(res.ok ? ('发布检查通过' + (res.warnings ? '（' + res.warnings + ' 条提示）' : '')) : ('发现 ' + res.errors + ' 项阻塞错误'), !res.ok);
    } catch (e) {
      toast('发布检查失败：' + e.message, true);
    } finally { busy(checkBtn, false); }
  });

  const copyBtn = h('button', { class: 'small ghost', type: 'button' }, '复制发布清单');
  copyBtn.addEventListener('click', async () => {
    const sheet = buildClientPublishSheet(d, cat);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(sheet);
        toast('已复制发布清单，可直接粘贴到 MMD 发布页');
      } else {
        throw new Error('clipboard unavailable');
      }
    } catch {
      openModal(frag(
        h('h2', { style: { margin: '0 0 8px', fontSize: '15px' } }, '发布清单（手动复制）'),
        h('div', { class: 'terminal' }, sheet)
      ), '发布清单');
    }
  });

  // Header row
  view.appendChild(h('div', { class: 'editor-head', style: { flexWrap: 'wrap' } },
    h('h2', {}, '发布信息'),
    h('span', { class: 'path' }, 'src/publish.json'),
    modePill,
    h('div', { class: 'spacer' }),
    checkBtn, copyBtn, saveBtn
  ));

  const leftCol = h('div', { class: 'stack' });

  // Card 1: Title / Intro / Origin / Cover
  const titleInput = h('input', {
    value: d.title || '',
    placeholder: '例：夜幕连线NightLink——主播/金主模拟器（前 24 字决定首页首屏观感）',
    oninput: (ev) => { d.title = ev.target.value; state.publishDirty = true; markDirty(); updateLiveUI(); }
  });
  const introInput = h('textarea', {
    value: d.intro || '',
    style: { minHeight: '96px' },
    placeholder: '例：【卖点/版本/特性】用 1–2 句有张力的钩子讲清场景、角色反差与核心玩法…',
    oninput: (ev) => { d.intro = ev.target.value; state.publishDirty = true; markDirty(); updateLiveUI(); }
  });
  const snippetBar = h('div', { class: 'chips', style: { marginTop: '6px' } });
  for (const snip of (cat.snippets || [])) {
    snippetBar.appendChild(h('button', {
      type: 'button',
      class: 'chip',
      title: '插入：' + snip.text,
      onclick: () => {
        const cur = introInput.value || '';
        const next = snip.id === 'feature'
          ? (cur.startsWith('【') ? cur : snip.text + cur)
          : (cur ? (cur.endsWith('\n') || cur.endsWith('。') ? cur + snip.text : cur + '\n' + snip.text) : snip.text);
        introInput.value = next;
        d.intro = next;
        state.publishDirty = true; markDirty();
        updateLiveUI();
        introInput.focus();
      }
    }, '+ ' + snip.label));
  }
  const originSel = h('select', {
    onchange: (ev) => { d.origin = ev.target.value; state.publishDirty = true; markDirty(); updateLiveUI(); }
  }, origins.map((o) => h('option', { value: o.id, selected: o.id === d.origin }, o.label)));
  const coverInput = h('input', {
    value: d.cover || '',
    placeholder: 'src/cover.jpg 或 @资产名 或 https://…',
    oninput: (ev) => { d.cover = ev.target.value; state.publishDirty = true; markDirty(); updateLiveUI(); }
  });
  const coverFileInput = h('input', {
    type: 'file',
    accept: 'image/png,image/jpeg,image/webp,image/gif,image/avif',
    style: { display: 'none' },
    onchange: (ev) => {
      const file = ev.target.files && ev.target.files[0];
      ev.target.value = '';
      if (file) uploadLocalCoverFile(file, coverUploadBtn, () => drawPublish(view));
    }
  });
  const coverUploadBtn = h('button', {
    type: 'button',
    class: 'small accent',
    onclick: () => coverFileInput.click()
  }, '上传本地封面');
  const imgAssets = (state.artwork || []).filter((x) => assetTypeOf(x) === 'image');
  const openCoverAssetModal = () => {
    openModal(frag(
      h('h2', { style: { margin: '0 0 6px', fontSize: '15px' } }, '从图片资产选用封面'),
      h('div', { class: 'hint', style: { marginBottom: '12px' } }, '点击任一图片资产即可将其设为 @资产名 封面（共 ' + imgAssets.length + ' 张）：'),
      h('div', { class: 'asset-picker', style: { maxHeight: '58vh' } },
        imgAssets.map((item) => h('button', {
          type: 'button',
          class: 'asset-pick' + (d.cover === '@' + item.name ? ' on' : ''),
          onclick: () => {
            d.cover = '@' + item.name;
            coverInput.value = d.cover;
            state.publishDirty = true; markDirty();
            updateLiveUI();
            closeModal();
          }
        }, h('img', { class: 'art-thumb', src: item.src, alt: '', referrerpolicy: 'no-referrer' }), h('span', { class: 'asset-pick-name' }, item.name)))
      )
    ), '选择封面资产');
  };
  const coverPickAssetBtn = imgAssets.length ? h('button', {
    type: 'button',
    class: 'small ghost',
    onclick: openCoverAssetModal
  }, '从资产选图 (' + imgAssets.length + ')') : null;
  const coverClearBtn = h('button', {
    type: 'button',
    class: 'small ghost',
    onclick: () => {
      d.cover = '';
      coverInput.value = '';
      state.publishDirty = true; markDirty();
      updateLiveUI();
    }
  }, '清除');

  leftCol.appendChild(h('div', { class: 'card form' },
    h('h3', { style: { margin: '0' } }, '基本信息'),
    h('div', { class: 'field' },
      h('div', { class: 'row', style: { marginBottom: '5px' } },
        h('label', { style: { margin: '0' } }, '作品标题'),
        h('div', { class: 'spacer' }),
        titleCounter
      ),
      titleInput
    ),
    h('div', { class: 'field' },
      h('div', { class: 'row', style: { marginBottom: '5px' } },
        h('label', { style: { margin: '0' } }, '作品简介'),
        h('div', { class: 'spacer' }),
        introCounter
      ),
      introInput,
      snippetBar
    ),
    h('div', { class: 'f2' },
      h('div', { class: 'field' }, h('label', {}, '原创属性'), originSel),
      h('div', { class: 'field' },
        h('div', { class: 'row', style: { marginBottom: '5px' } },
          h('label', { style: { margin: '0' } }, '封面图'),
          h('div', { class: 'spacer' }),
          coverUploadBtn,
          coverPickAssetBtn,
          d.cover ? coverClearBtn : null,
          coverFileInput
        ),
        coverInput
      )
    ),
    h('div', { class: 'hint' }, '同步用作预览背景与顶栏头像；支持本地上传/拖拽 PNG · JPG · WebP · GIF（动图）或填 @资产名 / 外链。')
  ));

  // Card 1.5: 开场选项（最多 5 条；同步进预览「你可以选择开场」与 v2 alternate_greetings）
  const maxOpenings = limits.maxOpenings || 5;
  if (!Array.isArray(d.openings)) d.openings = [];
  const openingsListHost = h('div', { style: { marginTop: '8px' } });
  const openingsCountLabel = h('span', { class: 'count' });
  const addOpeningBtn = h('button', {
    type: 'button',
    class: 'small',
    'data-action': 'add-opening',
    onclick: () => {
      if (d.openings.length >= maxOpenings) { toast('开场选项最多 ' + maxOpenings + ' 条', true); return; }
      d.openings.push('');
      state.publishDirty = true; markDirty();
      drawOpenings();
      const inputs = openingsListHost.querySelectorAll('textarea');
      if (inputs.length) inputs[inputs.length - 1].focus();
    }
  }, '+ 添加开场选项');
  const drawOpenings = () => {
    clear(openingsListHost);
    const nonEmpty = d.openings.filter((x) => String(x || '').trim()).length;
    openingsCountLabel.textContent = nonEmpty + ' / ' + maxOpenings + ' 条';
    addOpeningBtn.disabled = d.openings.length >= maxOpenings;
    if (!d.openings.length) {
      openingsListHost.appendChild(h('div', { class: 'hint' }, '未填写时预览页会显示 3 条默认占位示意；添加后预览「你可以选择开场」将渲染这里的真实内容。'));
      return;
    }
    d.openings.forEach((text, idx) => {
      const ta = h('textarea', {
        rows: 2,
        value: text,
        'aria-label': '开场选项 ' + (idx + 1),
        placeholder: '既可写具体开场选项（玩家点击填入输入框），也可写游玩提示或操作指引…',
        oninput: (ev) => {
          d.openings[idx] = ev.target.value;
          state.publishDirty = true; markDirty();
          openingsCountLabel.textContent = d.openings.filter((x) => String(x || '').trim()).length + ' / ' + maxOpenings + ' 条';
        }
      });
      openingsListHost.appendChild(h('div', { class: 'opening-item' },
        h('span', { class: 'opening-num' }, (idx + 1) + '.'),
        ta,
        h('div', { class: 'opening-actions' },
          idx > 0 ? h('button', {
            type: 'button', class: 'icon-btn', title: '上移',
            onclick: () => {
              const tmp = d.openings[idx - 1]; d.openings[idx - 1] = d.openings[idx]; d.openings[idx] = tmp;
              state.publishDirty = true; markDirty(); drawOpenings();
            }
          }, '↑') : null,
          idx < d.openings.length - 1 ? h('button', {
            type: 'button', class: 'icon-btn', title: '下移',
            onclick: () => {
              const tmp = d.openings[idx + 1]; d.openings[idx + 1] = d.openings[idx]; d.openings[idx] = tmp;
              state.publishDirty = true; markDirty(); drawOpenings();
            }
          }, '↓') : null,
          h('button', {
            type: 'button', class: 'icon-btn danger', title: '删除此项',
            onclick: () => {
              d.openings.splice(idx, 1);
              state.publishDirty = true; markDirty(); drawOpenings();
            }
          }, '×')
        )
      ));
    });
  };
  drawOpenings();
  leftCol.appendChild(h('div', { class: 'card' },
    h('div', { class: 'row wrap' },
      h('h3', { style: { margin: '0' } }, '开场选项'),
      openingsCountLabel,
      h('div', { class: 'spacer' }),
      addOpeningBtn
    ),
    h('div', { class: 'hint', style: { marginTop: '4px' } }, '显示在玩家首屏「你可以选择开场」下方（最多 5 条），既可作真正开场选项，也可作游玩说明与指引；同步写入预览与 v2 整卡 alternate_greetings。'),
    openingsListHost
  ));

  // Card 2: Official Partitions (v3.5)
  const partCard = h('div', { class: 'card' },
    h('div', { class: 'row wrap', style: { marginBottom: '10px' } },
      h('h3', { style: { margin: '0' } }, '官方分区（' + (cat.version || 'v3.5') + '）'),
      h('div', { class: 'spacer' }),
      h('span', { class: 'hint' }, '敏感分区优先级：' + (cat.sensitivePriority || ''))
    ),
    banner,
    selectedPartsHost,
    h('div', { class: 'rule' })
  );
  for (const group of (cat.categories || [])) {
    const chips = h('div', { class: 'chips' });
    for (const name of (group.items || [])) {
      const cls = 'chip' + (sensitiveSet.has(name) ? ' sensitive' : name === 'SFW' ? ' sfw-chip' : '') + (d.partitions.includes(name) ? ' on' : '');
      chips.appendChild(h('button', {
        type: 'button',
        class: cls,
        dataset: { partition: name },
        onclick: () => togglePartition(name)
      }, name));
    }
    partCard.appendChild(h('div', { class: 'part-cat' },
      h('div', { class: 'part-cat-head' }, h('b', {}, group.label), group.note ? h('span', {}, group.note) : null),
      chips
    ));
  }
  leftCol.appendChild(partCard);

  // Card 3: Custom Tags
  const tagInput = h('input', { placeholder: '输入自定义标签，回车添加（如：多女主、双视角、高压博弈）', style: { flex: '1', padding: '7px 10px', fontSize: '12px' } });
  const addTag = () => {
    const raw = tagInput.value.trim().replace(/^#+/, '').trim();
    if (!raw) return;
    if (raw.length > (limits.maxTagLength || 24)) { toast('单个标签最多 ' + (limits.maxTagLength || 24) + ' 字符', true); return; }
    if (d.tags.length >= (limits.maxTags || 20)) { toast('自定义标签最多 ' + (limits.maxTags || 20) + ' 个', true); return; }
    if (!d.tags.includes(raw)) {
      d.tags = [...d.tags, raw];
      state.publishDirty = true; markDirty();
      updateLiveUI();
    }
    tagInput.value = '';
  };
  tagInput.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); addTag(); } });
  leftCol.appendChild(h('div', { class: 'card' },
    h('div', { class: 'row', style: { marginBottom: '8px' } },
      h('h3', { style: { margin: '0' } }, '自定义标签'),
      h('div', { class: 'spacer' }),
      h('span', { class: 'hint' }, '可选补充，不可替代必选敏感分区')
    ),
    tagsHost,
    h('div', { class: 'row' }, tagInput, h('button', { type: 'button', class: 'small', onclick: addTag }, '添加标签'))
  ));

  // Right sticky column: Homepage Card Live Preview + Compliance Gate
  const rightCol = h('div', { class: 'publish-sticky' },
    h('div', { class: 'card' },
      h('div', { class: 'row', style: { marginBottom: '12px' } },
        h('h3', { style: { margin: '0' } }, '首页卡片预览'),
        h('div', { class: 'spacer' }),
        h('span', { class: 'hint' }, '可拖拽图片换封面')
      ),
      previewCardHost,
      h('div', { style: { marginTop: '10px' } }, previewHint)
    ),
    h('div', { class: 'card' },
      h('div', { class: 'row', style: { marginBottom: '8px' } },
        h('h3', { style: { margin: '0' } }, '发布合规门禁'),
        h('div', { class: 'spacer' }),
        h('span', { class: 'hint' }, '细则 v3.5')
      ),
      validationHost
    )
  );

  view.appendChild(h('div', { class: 'page-wide publish-layout' }, leftCol, rightCol));
  updateLiveUI();
  restoreScroll(scroll, view);
}


export { renderPublishTab, drawPublish };
