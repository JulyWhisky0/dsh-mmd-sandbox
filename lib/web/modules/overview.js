import {
  $, state, app, EMBED, AUTH_TOKEN, TEXT_RE, isWritableFile, h, append, frag, clear, captureScroll, restoreScroll, bytes, fmtTime, ruleCountText, toast, readErrorText, anyPending, setPending, syncActionButtons, pendingLine, setViewBusy, beginViewWork, viewWorkCurrent, endViewWork, viewActions, viewState, projectErrorView, focusables, activeDialog, trapDialogFocus, markDirty, guardDirty, api, errorText, problemRows, busy, showError, openModal, closeModal
} from './core.js';

function resolveOverviewCoverUrl(pub) {
  if (!pub || !pub.cover) return '';
  const raw = String(pub.cover || '').trim();
  if (/^src\/cover\.(png|jpe?g|webp|gif|avif)$/i.test(raw.replace(/\\/g, '/'))) {
    let url = '/mmd/api/project/' + encodeURIComponent(state.slug) + '/cover';
    const qs = [];
    if (state.root) qs.push('root=' + encodeURIComponent(state.root));
    if (AUTH_TOKEN) qs.push('token=' + encodeURIComponent(AUTH_TOKEN));
    if (state.coverStamp) qs.push('t=' + state.coverStamp);
    return url + (qs.length ? '?' + qs.join('&') : '');
  }
  if (pub.coverUrl) {
    let url = String(pub.coverUrl);
    if (url.startsWith('/mmd/api/')) {
      const qs = [];
      if (state.root) qs.push('root=' + encodeURIComponent(state.root));
      if (AUTH_TOKEN) qs.push('token=' + encodeURIComponent(AUTH_TOKEN));
      if (qs.length) url += (url.includes('?') ? '&' : '?') + qs.join('&');
    }
    return url;
  }
  return '';
}

function renderOverview() {
  const s = state.summary;
  const view = $('#view');
  const scroll = captureScroll(view);
  clear(view);
  const content = s.content;
  const pub = s.publish || {};
  const pubParts = Array.isArray(pub.partitions) ? pub.partitions : [];
  const coverUrl = resolveOverviewCoverUrl(pub);
  const titleText = (pub.title && pub.title.trim()) || s.name || s.slug;
  const introText = (pub.intro && pub.intro.trim()) || s.summary || '暂未填写作品简介。';
  const tags = [
    h('span', { class: 'pill ' + (s.built ? 'ok' : 'muted') }, s.built ? '已构建' : '尚未构建'),
    h('span', { class: 'pill' }, pubParts.includes('SFW') ? 'SFW 全年龄' : 'NSFW 默认'),
    ...pubParts.slice(0, 6).map((p) => h('span', { class: 'tag' }, p)),
    pubParts.length > 6 ? h('span', { class: 'tag' }, '+' + (pubParts.length - 6)) : null
  ];

  const wrap = h('div', { class: 'page-wrap stack' });

  wrap.appendChild(h('div', { class: 'card ov-hero' },
    h('div', { class: 'ov-hero-top' },
      h('div', {
        class: 'ov-cover',
        title: '点击编辑发布信息与封面',
        onclick: () => app.switchTab('publish')
      },
        coverUrl
          ? h('img', { src: coverUrl, alt: titleText, referrerpolicy: 'no-referrer' })
          : h('span', { class: 'ov-cover-ph' }, titleText.slice(0, 2))
      ),
      h('div', { class: 'hero-main' },
        h('div', { class: 'row wrap', style: { gap: '10px', marginBottom: '6px' } },
          h('div', { class: 'hero-title', style: { margin: '0' } }, titleText),
          h('span', { class: 'tag accent' }, s.version || 'v0.1.0')
        ),
        h('p', { class: 'hero-desc' }, introText),
        h('div', { class: 'hero-meta' }, tags)
      ),
      h('div', { class: 'ov-hero-actions' },
        h('button', { class: 'small ghost', type: 'button', onclick: () => app.switchTab('publish') }, '发布信息'),
        h('button', { class: 'small accent', type: 'button', 'data-action': 'preview', onclick: (e) => doPreview(e.currentTarget) }, '打开预览')
      )
    ),
    h('div', { class: 'ov-metrics' },
      stat((s.persona ? s.persona.length : 0).toLocaleString(), '人设字数', '上限 10,000', () => app.switchTab('persona')),
      stat(s.worldbook.count, '世界书条目', '常驻 + 触发', () => app.switchTab('worldbook')),
      stat(s.config.rules, '场景规则', 'sceneRules', () => app.switchTab('rules')),
      stat(s.assetCount || (s.artwork && s.artwork.count) || 0, '外链资产', content ? (content.records + ' 条内容记录') : 'artwork.json', () => app.switchTab('assets'))
    )
  ));

  wrap.appendChild(artifactsCard());

  const grid = h('div', { class: 'grid g2' });
  grid.appendChild(buildCard());
  grid.appendChild(checkCard());
  wrap.appendChild(grid);

  view.appendChild(wrap);
  restoreScroll(scroll, view);
  syncActionButtons();
}
function stat(value, label, sub, onclick) {
  return h('button', {
    type: 'button',
    class: 'stat' + (onclick ? ' clickable' : ''),
    onclick
  }, h('b', {}, value), h('span', {}, label), sub ? h('div', { class: 'sub' }, sub) : null);
}
function artifactDownloadHref(name) {
  const dl = [];
  if (state.root) dl.push('root=' + encodeURIComponent(state.root));
  if (AUTH_TOKEN) dl.push('token=' + encodeURIComponent(AUTH_TOKEN));
  return '/mmd/download/' + state.slug + '/' + name + (dl.length ? '?' + dl.join('&') : '');
}
async function doExportV2(btn) {
  if (!state.slug || anyPending()) return;
  busy(btn, true, '导出中…');
  try {
    const r = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/export', { method: 'POST', body: { format: 'all' } });
    if (state.summary) {
      state.summary.built = true;
      state.summary.exports = { json: true, png: true };
    }
    const sizes = (r.files || []).map((f) => f.name + ' (' + bytes(f.bytes) + ')').join(' · ');
    toast('已导出 v2 整卡：' + sizes + (r.coverNote ? '；' + r.coverNote : ''));
    if (state.tab === 'overview') app.renderTab();
  } catch (e) {
    toast('导出失败：' + e.message, true);
    showError('导出 v2 整卡失败', readErrorText(e));
  } finally { busy(btn, false); }
}
function artifactsCard() {
  const built = !!(state.summary && state.summary.built);
  const ex = (state.summary && state.summary.exports) || {};
  const names = ['persona.txt', 'worldbook.json', 'regex.json'];
  const card = h('div', { class: 'card' },
    h('div', { class: 'row wrap' },
      h('h3', { style: { margin: '0' } }, '交付与产物导出'),
      h('div', { class: 'spacer' }),
      h('button', { class: 'small primary', type: 'button', onclick: (e) => doExportV2(e.currentTarget) }, '导出 v2 整卡 (PNG + JSON)')
    )
  );
  const row = h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', marginTop: '12px' } });
  const v2List = [['card-v2.png', !!ex.png, 'v2 PNG 整卡'], ['card-v2.json', !!ex.json, 'v2 JSON 整卡']];
  for (const [name, ready, label] of v2List) {
    const href = artifactDownloadHref(name);
    row.appendChild(ready
      ? h('a', { class: 'dl-chip accent', href, download: name }, '↓ ' + label + ' (' + name + ')')
      : h('span', { class: 'dl-chip disabled' }, label + '（点右上角导出）'));
  }
  for (const name of names) {
    const href = artifactDownloadHref(name);
    row.appendChild(built
      ? h('a', { class: 'dl-chip', href, download: name }, '↓ ' + name)
      : h('span', { class: 'dl-chip disabled' }, name));
  }
  card.appendChild(row);
  return card;
}
function buildCard() {
  const r = state.buildReport;
  const card = h('div', { class: 'card' },
    h('div', { class: 'row' }, h('h3', { style: { margin: '0' } }, '构建'), h('div', { class: 'spacer' }), h('button', { class: 'small ghost', type: 'button', 'data-action': 'build', onclick: (e) => doBuild(e.currentTarget) }, '重新构建'))
  );
  if (state.pending.build) {
    card.setAttribute('aria-busy', 'true');
    card.appendChild(pendingLine('正在构建，完成后会刷新报告…'));
  }
  if (state.buildError) card.appendChild(h('div', { class: 'terminal', style: { marginTop: '10px', maxHeight: '190px' } }, state.buildError));
  else if (!r) card.appendChild(h('div', { class: 'hint', style: { marginTop: '6px' } }, '还没有构建记录。构建会注入人设、开场白、内容数据，调用 build_sbk.py。'));
  else {
    // 只认 report.ok === true；失败构建也会写 build.json，不能看到记录就说成功。
    const ok = r.ok === true;
    card.appendChild(h('div', { class: 'row wrap', style: { marginTop: '8px' } },
      h('span', { class: 'pill ' + (ok ? 'ok' : 'bad') }, ok ? '构建成功' : '构建失败'),
      h('span', { class: 'pill' }, 'regex ' + bytes(r.bytes && r.bytes.regex)),
      ruleCountText(r.ruleCounts) ? h('span', { class: 'pill' }, ruleCountText(r.ruleCounts)) : null,
      h('span', { class: 'pill' }, (r.errors || 0) + ' err / ' + (r.warnings || 0) + ' warn'),
      h('span', { class: 'hint' }, fmtTime(r.builtAt) + ' · ' + (r.ms || 0) + ' ms')
    ));
    if (!ok) {
      const problems = (r.problems || []).filter((p) => p && p.level !== 'ok');
      if (problems.length) card.appendChild(problemRows(problems));
      else if (Array.isArray(r.errorMessages) && r.errorMessages.length) card.appendChild(h('div', { class: 'terminal', style: { marginTop: '10px', maxHeight: '190px' } }, r.errorMessages.join('\n')));
    }
    if (r.content) card.appendChild(h('div', { class: 'hint', style: { marginTop: '4px' } }, '内容渲染：' + r.content.collections + ' 集合 / ' + r.content.records + ' 记录 / ' + r.content.views + ' 视图'));
    if (r.log) {
      const details = h('details', { class: 'log-details' },
        h('summary', {}, '构建日志'),
        h('div', { class: 'terminal', style: { maxHeight: '190px' } }, r.log)
      );
      if (!ok) details.open = true;
      card.appendChild(details);
    }
  }
  return card;
}
function checkCard() {
  const r = state.checkReport;
  const card = h('div', { class: 'card' },
    h('div', { class: 'row' }, h('h3', { style: { margin: '0' } }, '静态检查'), h('div', { class: 'spacer' }), h('button', { class: 'small ghost', type: 'button', 'data-action': 'check', onclick: (e) => doCheck(e.currentTarget) }, '运行检查'))
  );
  if (state.pending.check) {
    card.setAttribute('aria-busy', 'true');
    card.appendChild(pendingLine('正在运行静态检查，不会构建或写产物…'));
    return card;
  }
  if (state.checkError) card.appendChild(h('div', { class: 'terminal', style: { marginTop: '10px' } }, state.checkError));
  else if (!r) card.appendChild(h('div', { class: 'hint', style: { marginTop: '6px' } }, '检查人设、开场白、世界书、资产、规则语法与平台上限（不写产物）。'));
  else {
    card.appendChild(h('div', { class: 'row wrap', style: { marginTop: '8px' } },
      h('span', { class: 'pill ' + (r.errors ? 'bad' : 'ok') }, r.ok ? '通过' : r.errors + ' 项错误'),
      h('span', { class: 'pill' }, (r.warnings || 0) + ' 警告'),
      ruleCountText(r.ruleCounts) ? h('span', { class: 'pill' }, ruleCountText(r.ruleCounts)) : null,
      h('span', { class: 'hint' }, fmtTime(r.checkedAt))
    ));
    const nonOk = (r.problems && r.problems.length)
      ? r.problems
      : (r.checks || []).filter((c) => c && c.level !== 'ok').map((c) => ({ level: c.level === 'error' ? 'error' : 'warning', code: c.code, origin: c.origin, message: c.message }));
    if (nonOk.length) card.appendChild(problemRows(nonOk, 30));
    else card.appendChild(h('div', { class: 'hint', style: { marginTop: '10px' } }, '全部检查项均通过。'));
  }
  return card;
}
function setCheckBusy() { app.updateStatus(); }

async function doBuild(btn) {
  if (!state.slug || anyPending()) return;
  const slug = state.slug;
  const token = state.token;
  state.buildError = null; state.checkError = null;
  setPending('build', true);
  try {
    const r = await api('/mmd/api/project/' + encodeURIComponent(slug) + '/build', { method: 'POST', body: {} });
    if (slug !== state.slug || token !== state.token) return;
    state.buildReport = r;
    if (r.ok === true) {
      if (state.summary) state.summary.built = true;
      state.checkReport = null;
      toast('构建完成：regex ' + bytes(r.bytes && r.bytes.regex) + (state.tab === 'overview' ? '' : '，可在概览查看'));
    } else {
      // HTTP 200 + ok:false：构建器已失败，旧产物被恢复。绝不能显示成功。
      if (state.summary) state.summary.built = false;
      const failed = Array.isArray(r.problems) ? r.problems.filter((p) => p && p.level === 'error').length : 0;
      const failText = (r.problems || []).filter((p) => p && p.level === 'error').map((p) => p.message || p.code || '').join('\n');
      toast('构建失败：' + ((r.errors || 0) || failed) + ' 项错误', true);
      if (state.tab !== 'overview') showError('构建失败', failText || (r.errorMessages || []).join('\n') || '构建器返回失败。');
    }
    await app.loadProjects(true);
    if (slug !== state.slug || token !== state.token) return;
    if (state.tab === 'overview') app.renderTab(); else app.updateStatus();
  } catch (e) {
    if (slug !== state.slug || token !== state.token) return;
    state.buildError = readErrorText(e);
    toast('构建失败', true);
    showError('构建失败', state.buildError);
    if (state.tab === 'overview') app.renderTab(); else app.updateStatus();
  } finally {
    setPending('build', false);
  }
}
async function doCheck(btn) {
  if (!state.slug || anyPending()) return;
  const slug = state.slug;
  const token = state.token;
  state.checkError = null; state.buildError = null;
  setPending('check', true);
  try {
    const r = await api('/mmd/api/project/' + encodeURIComponent(slug) + '/check', { method: 'POST', body: { build: false } });
    if (slug !== state.slug || token !== state.token) return;
    state.checkReport = r;
    toast(r.errors ? '检查发现 ' + r.errors + ' 项错误' : '检查通过', !!r.errors);
    if (state.tab === 'overview') app.renderTab(); else app.updateStatus();
  } catch (e) {
    if (slug !== state.slug || token !== state.token) return;
    state.checkError = readErrorText(e);
    toast('检查失败', true);
    showError('检查失败', state.checkError);
    if (state.tab === 'overview') app.renderTab(); else app.updateStatus();
  } finally {
    setPending('check', false);
  }
}
// 预览 URL 也要带 root：多工作区时服务端的默认 root 不一定是当前工作区。
function previewHref(url, bust = true) {
  const params = [];
  if (state.root) params.push('root=' + encodeURIComponent(state.root));
  if (AUTH_TOKEN) params.push('token=' + encodeURIComponent(AUTH_TOKEN));
  if (bust) params.push('t=' + Date.now());
  return params.length ? url + (url.includes('?') ? '&' : '?') + params.join('&') : url;
}
function setPreviewViewport(mode) {
  const next = mode === 'mobile' ? 'mobile' : 'desktop';
  state.previewViewport = next;
  const body = $('#preview-overlay .pv-body');
  if (body) body.classList.toggle('pv-mobile', next === 'mobile');
  const desk = $('#pv-vp-desktop');
  const mob = $('#pv-vp-mobile');
  if (desk) desk.classList.toggle('active', next === 'desktop');
  if (mob) mob.classList.toggle('active', next === 'mobile');
}
function openPreviewOverlay(returnFocus) {
  if (state.previewOpen) return;
  state.previewOpen = true;
  state.previewReturnFocus = returnFocus || document.activeElement;
  const overlay = $('#preview-overlay');
  if (!overlay) return;
  setPreviewViewport(state.previewViewport);
  overlay.classList.remove('hidden');
  overlay.setAttribute('aria-hidden', 'false');
  setTimeout(() => {
    if (!state.previewOpen) return;
    const close = $('#pv-close');
    if (close) close.focus();
  }, 20);
}
function sendPreviewHostPopup(name) {
  const frame = $('#pv-frame');
  if (!frame || !frame.contentWindow) return;
  if (!name || name === '__close__') {
    try { frame.contentWindow.postMessage({ type: 'mmd-preview-host', action: 'close' }, '*'); } catch {}
    return;
  }
  try { frame.contentWindow.postMessage({ type: 'mmd-preview-host', action: 'open', name }, '*'); } catch {}
}
function showPreview(url, opts = {}) {
  if (!state.previewOpen) openPreviewOverlay();
  state.previewUrl = url;
  const hostPopup = opts && typeof opts.hostPopup === 'string' ? opts.hostPopup : '';
  const frame = $('#pv-frame');
  const sel = $('#pv-host-select');
  if (sel) sel.value = hostPopup || '';
  if (frame) {
    if (hostPopup) {
      const onLoad = () => {
        frame.removeEventListener('load', onLoad);
        setTimeout(() => sendPreviewHostPopup(hostPopup), 120);
      };
      frame.addEventListener('load', onLoad);
    }
    frame.src = previewHref(url);
  }
  $('#pv-slug').textContent = state.slug || '';
  const detail = $('#pv-error-detail');
  if (detail) { detail.classList.add('hidden'); clear(detail); }
  $('#pv-loading').classList.add('hidden');
  syncActionButtons();
}
function showPreviewError(e) {
  const detail = $('#pv-error-detail');
  if (!detail) return;
  clear(detail);
  detail.appendChild(h('div', { style: { fontWeight: 600, marginBottom: '6px' } }, (e && e.message) || String(e)));
  const problems = (e && Array.isArray(e.problems)) ? e.problems : [];
  if (problems.length) detail.appendChild(problemRows(problems, 12));
  detail.appendChild(h('div', { class: 'row wrap', style: { justifyContent: 'center', marginTop: '12px' } },
    h('button', { class: 'small accent', type: 'button', onclick: () => openPreview(true) }, '重试生成'),
    h('button', { class: 'small ghost', type: 'button', onclick: hidePreview }, '关闭预览')
  ));
  detail.classList.remove('hidden');
  const open = $('#pv-open');
  if (open) open.disabled = true;
}
function hidePreview() {
  const overlay = $('#preview-overlay');
  if (!overlay || overlay.classList.contains('hidden')) return;
  state.previewToken += 1;
  state.previewOpen = false;
  overlay.classList.add('hidden');
  overlay.setAttribute('aria-hidden', 'true');
  const frame = $('#pv-frame');
  if (frame) frame.src = 'about:blank';
  const loading = $('#pv-loading');
  if (loading) loading.classList.add('hidden');
  const detail = $('#pv-error-detail');
  if (detail) { detail.classList.add('hidden'); clear(detail); }
  syncActionButtons();
  const back = state.previewReturnFocus;
  state.previewReturnFocus = null;
  if (back && typeof back.focus === 'function' && document.contains(back)) {
    setTimeout(() => { try { back.focus({ preventScroll: true }); } catch { back.focus(); } }, 0);
  }
}
function previewCurrent(run, slug, token) {
  return run === state.previewToken && slug === state.slug && token === state.token;
}
async function openPreview(force = false, opts = null) {
  if (!state.slug) { toast('先选择项目', true); return; }
  if (state.pending.preview) return;
  if (anyPending()) { toast('正在构建 / 检查，完成后再预览', true); return; }
  const hostPopup = opts && typeof opts === 'object' && typeof opts.hostPopup === 'string' ? opts.hostPopup : '';
  const slug = state.slug;
  const token = state.token;
  const run = ++state.previewToken;
  const opener = document.activeElement;
  setPending('preview', true);
  state.previewError = null;
  openPreviewOverlay(opener);
  $('#pv-slug').textContent = slug;
  const detail = $('#pv-error-detail');
  if (detail) { detail.classList.add('hidden'); clear(detail); }
  $('#pv-loading').classList.remove('hidden');
  const frame = $('#pv-frame');
  if (frame) frame.src = 'about:blank';
  const label = $('#pv-loading-text');
  label.textContent = '读取预览…';
  const started = Date.now();
  const timer = setInterval(() => { label.textContent = '首次生成预览，已用 ' + Math.round((Date.now() - started) / 1000) + ' 秒'; }, 1000);
  try {
    let info = null;
    try { info = await api('/mmd/api/project/' + encodeURIComponent(slug) + '/preview'); } catch {}
    if (!previewCurrent(run, slug, token)) return;
    // buildOk=false：最近一次构建失败，缓存里是旧产物；宁可在预览层报错，
    // 也不能把上一次的内容当成这次的结果展示。
    const mustBuild = force || !info || info.exists !== true || info.stale === true || info.buildOk === false;
    if (!mustBuild) {
      showPreview(info.url, { hostPopup });
      toast('预览已就绪（缓存）');
      return;
    }
    label.textContent = '首次生成预览，约 10–20 秒…';
    const r = await api('/mmd/api/project/' + encodeURIComponent(slug) + '/preview', { method: 'POST', body: { force } });
    if (!previewCurrent(run, slug, token)) return;
    if (state.summary) state.summary.built = true;
    showPreview(r.url, { hostPopup });
    toast(r.cached ? '预览已就绪（缓存）' : '预览已生成：' + bytes(r.bytes));
    app.updateStatus();
  } catch (e) {
    if (!previewCurrent(run, slug, token)) return;
    state.previewError = readErrorText(e);
    state.previewUrl = null;
    label.textContent = '预览失败：' + ((e && e.message) || String(e));
    // 失败时不能把上一次的预览留在 iframe 里充当本次结果。
    if (frame) frame.src = 'about:blank';
    showPreviewError(e);
    toast('预览失败', true);
  } finally {
    clearInterval(timer);
    setPending('preview', false);
  }
}
function doPreview(btn) { return openPreview(false, btn); }


export {
  renderOverview, doBuild, doCheck, doPreview, openPreview, hidePreview, setPreviewViewport, previewHref, sendPreviewHostPopup
};
