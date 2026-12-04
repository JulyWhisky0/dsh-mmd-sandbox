import {
  $, state, app, EMBED, AUTH_TOKEN, TEXT_RE, isWritableFile, h, append, frag, clear, captureScroll, restoreScroll, bytes, fmtTime, ruleCountText, toast, readErrorText, anyPending, setPending, syncActionButtons, pendingLine, setViewBusy, beginViewWork, viewWorkCurrent, endViewWork, viewActions, viewState, projectErrorView, focusables, activeDialog, trapDialogFocus, markDirty, guardDirty, api, errorText, problemRows, busy, infoTip, showError, openModal, closeModal
} from './core.js';
import { assetTypeOf } from './assets.js';

// ---------- publish (标题 / 简介 / 分区 / 标签 + 首页卡片预览) ----------
const LOCAL_COVER_RE = /^src\/cover\.(png|jpe?g|webp|gif|avif)$/i;
function autoGrowTextarea(ta, minHeight, maxHeight = 260) {
  if (!ta) return;
  ta.style.height = 'auto';
  const nextH = Math.max(minHeight, (ta.scrollHeight || 0) + 2);
  ta.style.height = Math.min(nextH, maxHeight) + 'px';
  ta.style.overflowY = nextH <= maxHeight ? 'hidden' : 'auto';
}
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
  let d = state.publish;
  const cat = state.publishCatalog || { limits: { title: 140, intro: 140, titleVisibleHint: 24, introVisibleHint: 46 }, sensitivePartitions: [], categories: [], origins: [], snippets: [] };
  const limits = cat.limits || { title: 140, intro: 140, titleVisibleHint: 24, introVisibleHint: 46 };
  const sensitiveSet = new Set(cat.sensitivePartitions || []);
  const origins = cat.origins && cat.origins.length ? cat.origins : [
    { id: 'original', label: '原创' }, { id: 'repost', label: '转载' }, { id: 'adapted', label: '授权改编' }
  ];

  const modePill = h('span', { class: 'pill' });
  const titleCounter = h('span', { class: 'count' });
  const introCounter = h('span', { class: 'count' });
  const banner = h('div', { class: 'publish-banner sfw hidden' });
  const previewCardHost = h('div', {});
  const selectedPartsHost = h('div', { class: 'chips', style: { marginTop: '8px' } });
  const tagsHost = h('div', { class: 'chips', style: { marginBottom: '10px' } });
  const validationHost = h('div', {});

  const coverImg = h('img', { alt: '' });
  const coverPh = h('div', { class: 'mmd-home-cover-ph' });
  const sfwBadge = h('span', { class: 'mmd-home-sfw' }, 'SFW');
  const originBadge = h('span', { class: 'mmd-home-origin' });
  const coverMeta = h('div', { class: 'mmd-home-cover-meta' },
    h('span', {}, '💬 12.8K'),
    h('span', { class: 'dim' }, '作者预览')
  );
  const coverBox = h('div', {
    class: 'mmd-home-cover',
    title: '拖拽本地图片到这里可直接上传为封面',
    ondragover: (ev) => { ev.preventDefault(); ev.currentTarget.classList.add('drop-active'); },
    ondragleave: (ev) => { ev.currentTarget.classList.remove('drop-active'); },
    ondrop: (ev) => {
      ev.preventDefault();
      ev.currentTarget.classList.remove('drop-active');
      const file = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
      if (file) uploadLocalCoverFile(file, null, () => syncFormFromState());
    }
  }, coverPh, originBadge, coverMeta);
  const cardTitleEl = h('div', { class: 'mmd-home-title' });
  const cardIntroEl = h('div', { class: 'mmd-home-intro' });
  const pillsBox = h('div', { class: 'mmd-home-pills' });
  previewCardHost.appendChild(h('div', { class: 'mmd-home-card' },
    coverBox,
    h('div', { class: 'mmd-home-body' },
      cardTitleEl,
      cardIntroEl,
      pillsBox,
      h('div', { class: 'mmd-home-foot' },
        h('span', {}, '9.9分'),
        h('span', { class: 'mmd-home-stars' }, '★★★★★'),
        h('span', { class: 'dim' }, '(预览)')
      )
    )
  ));
  let lastCoverUrl = null;
  let coverClearBtn = null;

  const updateLiveUI = () => {
    const tLen = (d.title || '').length;
    const iLen = (d.intro || '').length;
    const isSfw = (d.partitions || []).includes('SFW');

    modePill.className = 'pill ' + (isSfw ? 'warn' : 'ok');
    modePill.textContent = isSfw ? 'SFW' : 'NSFW';
    modePill.title = isSfw ? '已勾选 SFW：仅在 SFW 模式可见，不会进入默认首页' : '平台默认 NSFW 成人向，进入默认首页';

    titleCounter.textContent = tLen + ' / ' + limits.title;
    titleCounter.title = '首页两行约 ' + limits.titleVisibleHint + ' 字内完整显示';
    titleCounter.className = 'count' + (tLen > limits.title ? ' over' : tLen > limits.titleVisibleHint ? ' warn' : '');

    introCounter.textContent = iLen + ' / ' + limits.intro;
    introCounter.title = '首页三行约 ' + limits.introVisibleHint + ' 字内完整显示';
    introCounter.className = 'count' + (iLen > limits.intro ? ' over' : iLen > limits.introVisibleHint ? ' warn' : '');

    banner.className = 'publish-banner sfw' + (isSfw ? '' : ' hidden');
    banner.textContent = '已勾选 SFW：仅在 SFW 模式可见，不会进入默认首页';

    if (coverClearBtn) coverClearBtn.classList.toggle('hidden', !String(d.cover || '').trim());

    // Update MMD Homepage Card Preview in place (zero DOM teardown / image flicker)
    const coverUrl = resolvePublishCoverUrl(d.cover);
    const originLabel = (origins.find((o) => o.id === d.origin) || origins[0]).label;
    const cardTitle = (d.title || '').trim() || (state.summary && state.summary.name) || state.slug || '未命名作品';
    const cardIntro = (d.intro || '').trim() || '填写简介后预览效果…';

    coverImg.alt = cardTitle;
    if (!coverUrl) coverPh.textContent = cardTitle.slice(0, 2);
    if (coverUrl !== lastCoverUrl) {
      lastCoverUrl = coverUrl;
      if (coverUrl) {
        if (coverPh.parentNode === coverBox) coverPh.remove();
        coverImg.src = coverUrl;
        if (coverImg.parentNode !== coverBox) coverBox.prepend(coverImg);
      } else {
        if (coverImg.parentNode === coverBox) coverImg.remove();
        coverImg.removeAttribute('src');
        if (coverPh.parentNode !== coverBox) coverBox.prepend(coverPh);
      }
    }
    if (isSfw) {
      if (sfwBadge.parentNode !== coverBox) coverBox.insertBefore(sfwBadge, originBadge);
    } else if (sfwBadge.parentNode === coverBox) {
      sfwBadge.remove();
    }
    originBadge.textContent = originLabel;
    cardTitleEl.textContent = cardTitle;
    cardTitleEl.title = cardTitle;
    cardIntroEl.textContent = cardIntro;
    cardIntroEl.title = cardIntro;

    clear(pillsBox);
    const shownParts = (d.partitions || []).length ? d.partitions : ['未选分区'];
    for (const p of shownParts) {
      const cls = 'mmd-home-pill' + (sensitiveSet.has(p) ? ' sensitive' : p === 'SFW' ? ' sfw' : '');
      pillsBox.appendChild(h('span', { class: cls }, p));
    }

    // Render selected partitions summary
    clear(selectedPartsHost);
    if (!d.partitions.length) {
      selectedPartsHost.appendChild(h('span', { class: 'hint' }, '未选分区'));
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
    tagsHost.classList.toggle('hidden', !d.tags.length);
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
      validationHost.appendChild(h('div', { class: 'hint' }, '未发现问题'));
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

  const saveBtn = h('button', { class: 'primary small', type: 'button' }, '保存');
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
      markDirty(false);
      toast('已保存 src/publish.json');
      syncFormFromState();
    } catch (e) {
      toast('保存失败：' + e.message, true);
      showError('保存发布信息失败', readErrorText(e));
    } finally { busy(saveBtn, false); }
  };
  saveBtn.addEventListener('click', savePublish);
  state.saveAction = savePublish;

  const checkBtn = h('button', { class: 'small ghost', type: 'button' }, '合规检查');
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
      complianceCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      toast(res.ok ? ('发布检查通过' + (res.warnings ? '（' + res.warnings + ' 条提示）' : '')) : ('发现 ' + res.errors + ' 项阻塞错误'), !res.ok);
    } catch (e) {
      toast('发布检查失败：' + e.message, true);
    } finally { busy(checkBtn, false); }
  });

  const copyBtn = h('button', { class: 'small ghost', type: 'button' }, '复制清单');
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
        h('h2', {}, '发布清单（手动复制）'),
        h('div', { class: 'terminal' }, sheet)
      ), '发布清单');
    }
  });

  const leftCol = h('div', { class: 'stack' });

  // Card 1: Title / Intro / Origin / Cover
  const titleInput = h('input', {
    value: d.title || '',
    placeholder: '输入作品标题',
    oninput: (ev) => { d.title = ev.target.value; state.publishDirty = true; markDirty(); updateLiveUI(); }
  });
  const introInput = h('textarea', {
    value: d.intro || '',
    style: { minHeight: '96px' },
    placeholder: '输入作品简介',
    oninput: (ev) => {
      d.intro = ev.target.value;
      state.publishDirty = true; markDirty();
      autoGrowTextarea(introInput, 96, 260);
      updateLiveUI();
    }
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
        autoGrowTextarea(introInput, 96, 260);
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
    placeholder: '@资产名 或图片链接',
    oninput: (ev) => { d.cover = ev.target.value; state.publishDirty = true; markDirty(); updateLiveUI(); }
  });
  const coverFileInput = h('input', {
    type: 'file',
    accept: 'image/png,image/jpeg,image/webp,image/gif,image/avif',
    style: { display: 'none' },
    onchange: (ev) => {
      const file = ev.target.files && ev.target.files[0];
      ev.target.value = '';
      if (file) uploadLocalCoverFile(file, coverUploadBtn, () => syncFormFromState());
    }
  });
  const coverUploadBtn = h('button', {
    type: 'button',
    class: 'small accent',
    title: '支持 PNG · JPG · WebP · GIF 本地上传或拖拽至右侧封面预览，同步用作顶栏头像',
    onclick: () => coverFileInput.click()
  }, '上传封面');
  const imgAssets = (state.artwork || []).filter((x) => assetTypeOf(x) === 'image');
  const openCoverAssetModal = () => {
    openModal(frag(
      h('h2', {}, '从图片资产选用封面'),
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
  }, '资产选图 (' + imgAssets.length + ')') : null;
  coverClearBtn = h('button', {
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
    h('div', { class: 'field-inline' },
      h('label', {}, '原创属性'),
      originSel
    ),
    h('div', { class: 'field' },
      h('div', { class: 'field-head' },
        h('label', {}, '封面图'),
        h('div', { class: 'field-actions' },
          coverUploadBtn,
          coverPickAssetBtn,
          coverClearBtn,
          coverFileInput
        )
      ),
      coverInput
    )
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
    openingsCountLabel.textContent = nonEmpty + ' / ' + maxOpenings;
    addOpeningBtn.disabled = d.openings.length >= maxOpenings;
    if (!d.openings.length) {
      openingsListHost.appendChild(h('div', { class: 'hint' }, '暂无'));
      return;
    }
    d.openings.forEach((text, idx) => {
      const ta = h('textarea', {
        rows: 2,
        value: text,
        'aria-label': '开场选项 ' + (idx + 1),
        placeholder: '输入一条开场选项或游玩提示…',
        oninput: (ev) => {
          d.openings[idx] = ev.target.value;
          state.publishDirty = true; markDirty();
          openingsCountLabel.textContent = d.openings.filter((x) => String(x || '').trim()).length + ' / ' + maxOpenings;
          autoGrowTextarea(ta, 54, 240);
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
    requestAnimationFrame(() => {
      if (!openingsListHost.isConnected) return;
      for (const itemTa of openingsListHost.querySelectorAll('textarea')) {
        autoGrowTextarea(itemTa, 54, 240);
      }
    });
  };
  drawOpenings();
  leftCol.appendChild(h('div', { class: 'card' },
    h('div', { class: 'row wrap' },
      h('h3', { style: { margin: '0' } }, '开场选项'),
      infoTip('最多 5 条，同步写入预览「你可以选择开场」与 v2 整卡'),
      openingsCountLabel,
      h('div', { class: 'spacer' }),
      addOpeningBtn
    ),
    openingsListHost
  ));

  // Card 2: Official Partitions (v3.5)
  const partCard = h('div', { class: 'card' },
    h('div', { class: 'row wrap', style: { marginBottom: '10px' } },
      h('h3', { style: { margin: '0' } }, '官方分区'),
      infoTip('MMD 默认 NSFW 无需额外标记；仅纯全年龄作品选 SFW。' + (cat.sensitivePriority ? '敏感分区优先级：' + cat.sensitivePriority : ''))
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
      h('div', { class: 'part-cat-head' }, h('b', { title: group.note || null }, group.label)),
      chips
    ));
  }
  leftCol.appendChild(partCard);

  // Card 3: Custom Tags
  const tagInput = h('input', { placeholder: '输入标签，回车添加', style: { flex: '1', padding: '8px 12px', fontSize: '14px' } });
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
    h('div', { class: 'row', style: { marginBottom: '12px' } },
      h('h3', { style: { margin: '0' } }, '自定义标签')
    ),
    tagsHost,
    h('div', { class: 'row' }, tagInput, h('button', { type: 'button', class: 'small', onclick: addTag }, '添加'))
  ));

  // Card 4: Compliance Gate (leftCol so sticky preview stays lightweight and fits viewport)
  const complianceCard = h('div', { class: 'card publish-compliance' },
    h('div', { class: 'row', style: { marginBottom: '10px' } },
      h('h3', { style: { margin: '0' } }, '合规门禁')
    ),
    validationHost
  );
  leftCol.appendChild(complianceCard);

  const syncFormFromState = () => {
    d = state.publish;
    if (!Array.isArray(d.openings)) d.openings = [];
    titleInput.value = d.title || '';
    introInput.value = d.intro || '';
    originSel.value = d.origin || 'original';
    coverInput.value = d.cover || '';
    drawOpenings();
    updateLiveUI();
    requestAnimationFrame(() => {
      if (!introInput.isConnected) return;
      autoGrowTextarea(introInput, 96, 260);
    });
  };

  // Right sticky column: Homepage Card Live Preview only
  const rightCol = h('div', { class: 'publish-sticky' },
    h('div', { class: 'card publish-preview-card' },
      h('div', { class: 'row', style: { marginBottom: '10px' } },
        h('h3', { style: { margin: '0' }, title: '拖拽图片到下方封面区域可直接更换封面' }, '首页预览')
      ),
      previewCardHost
    )
  );

  const pageWrap = h('div', { class: 'page-wide' },
    h('div', { class: 'editor-head', style: { flexWrap: 'wrap' } },
      h('h2', {}, '发布信息'),
      modePill,
      h('div', { class: 'spacer' }),
      checkBtn, copyBtn, saveBtn
    ),
    h('div', { class: 'publish-layout' }, leftCol, rightCol)
  );
  view.appendChild(pageWrap);
  updateLiveUI();
  requestAnimationFrame(() => {
    if (!introInput.isConnected) return;
    autoGrowTextarea(introInput, 96, 260);
  });
  restoreScroll(scroll, view);
}


export { renderPublishTab, drawPublish };
