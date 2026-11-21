import {
  $, state, app, EMBED, AUTH_TOKEN, TEXT_RE, isWritableFile, h, append, frag, clear, bytes, fmtTime, ruleCountText, toast, readErrorText, anyPending, setPending, syncActionButtons, pendingLine, setViewBusy, beginViewWork, viewWorkCurrent, endViewWork, viewActions, viewState, projectErrorView, focusables, activeDialog, trapDialogFocus, markDirty, guardDirty, api, errorText, problemRows, busy, showError, openModal, closeModal
} from './core.js';

function renderOverview() {
  const s = state.summary;
  const view = clear($('#view'));
  const content = s.content;
  const pub = s.publish || {};
  const pubParts = Array.isArray(pub.partitions) ? pub.partitions : [];
  const tags = [
    h('span', { class: 'tag accent' }, s.codename || s.slug),
    h('span', { class: 'tag' }, s.version || '未标版本'),
    h('span', { class: 'tag' }, s.status || '未标状态'),
    h('span', { class: 'tag' }, s.built ? '已有构建产物' : '尚未构建'),
    h('span', { class: 'tag' }, pubParts.includes('SFW') ? 'SFW 模式可见' : 'NSFW 默认'),
    pubParts.length ? h('span', { class: 'tag' }, pubParts.length + ' 个分区') : null
  ];
  view.appendChild(h('div', { class: 'card hero' },
    h('div', { class: 'hero-row' },
      h('div', { class: 'hero-main' },
        h('div', { class: 'hero-title' }, (pub.title && pub.title.trim()) || s.name || s.slug),
        h('p', { class: 'hero-desc' }, (pub.intro && pub.intro.trim()) || s.summary || '还没有写项目简介。'),
        h('div', { class: 'hero-meta' }, tags)
      ),
      h('button', { class: 'small ghost', type: 'button', onclick: () => app.switchTab('publish') }, '编辑发布信息')
    ),
    h('div', { class: 'stats' },
      stat(s.worldbook.count, '世界书条目', 'worldbook.json'),
      stat(s.config.rules, '场景规则', 'sceneRules'),
      stat(content ? content.records : '—', content ? '内容记录' : '无内容库', content ? (content.collections.length + ' 集合 / ' + content.singletons.length + ' 单例') : 'persona + worldbook'),
      stat(s.built ? 'OK' : '—', '构建状态', s.built ? 'regex.json 已生成' : '点右上角构建')
    )
  ));

  const grid = h('div', { class: 'grid g2', style: { marginTop: '14px' } });
  grid.appendChild(buildCard());
  grid.appendChild(checkCard());
  view.appendChild(grid);
  view.appendChild(artifactsCard());

  const previewCard = h('div', { class: 'card', style: { marginTop: '14px' } },
    h('div', { class: 'row' },
      h('h3', { style: { margin: '0' } }, '沙盒预览'),
      h('div', { class: 'spacer' }),
      h('span', { class: 'hint' }, 'sandbox 隔离预览'),
      h('button', { class: 'small accent', type: 'button', 'data-action': 'preview', onclick: (e) => doPreview(e.currentTarget) }, '生成 / 刷新预览')
    )
  );
  if (state.previewUrl) {
    previewCard.appendChild(h('div', { style: { marginTop: '12px' } },
      h('iframe', { class: 'preview-frame', sandbox: 'allow-scripts allow-forms allow-modals allow-downloads', allow: 'autoplay; fullscreen', src: previewHref(state.previewUrl), title: '沙盒预览' })
    ));
  } else {
    previewCard.appendChild(h('div', { class: 'empty-card', style: { marginTop: '12px' } },
      h('div', {}, '还没有预览。点「生成 / 刷新预览」会先确认构建产物，再生成隔离预览。'),
      state.previewError ? h('div', { class: 'terminal', style: { marginTop: '10px', textAlign: 'left' } }, state.previewError) : null
    ));
  }
  view.appendChild(previewCard);
  syncActionButtons();
}
function stat(value, label, sub) {
  return h('div', { class: 'stat' }, h('b', {}, value), h('span', {}, label), sub ? h('div', { class: 'sub' }, sub) : null);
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
  const card = h('div', { class: 'card', style: { marginTop: '14px' } },
    h('div', { class: 'row wrap' },
      h('h3', { style: { margin: '0' } }, '产物与整卡导出'),
      h('div', { class: 'spacer' }),
      h('span', { class: 'hint' }, built ? '.mmd/ 拆分三件套 + v2 整卡' : '还没有构建'),
      h('button', { class: 'small accent', type: 'button', onclick: (e) => doExportV2(e.currentTarget) }, '导出 v2 整卡 (JSON + PNG)')
    )
  );
  const row = h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', marginTop: '10px' } });
  for (const name of names) {
    const href = artifactDownloadHref(name);
    row.appendChild(built ? h('a', { class: 'tag', href, download: name }, name) : h('span', { class: 'tag', style: { opacity: '.45' } }, name));
  }
  const v2List = [['card-v2.json', !!ex.json], ['card-v2.png', !!ex.png]];
  for (const [name, ready] of v2List) {
    const href = artifactDownloadHref(name);
    row.appendChild(ready ? h('a', { class: 'tag accent', href, download: name }, name) : h('span', { class: 'tag', style: { opacity: '.45' } }, name));
  }
  card.appendChild(row);
  card.appendChild(h('div', { class: 'hint', style: { marginTop: '8px' } },
    '提示：导入 v2 整卡前须在 MMD 新建角色卡，并在首次保存前将聊天页切换为「使用新版」（chatVersion: 1）；首次保存后不可修改。'));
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
  else if (!r) card.appendChild(h('div', { class: 'empty-card check-empty', style: { marginTop: '10px' } },
    h('div', {}, '还没有运行静态检查。检查不会构建，也不写产物。'),
    h('ul', {},
      h('li', {}, '人设 / 开场白长度'),
      h('li', {}, '世界书结构与关键词'),
      h('li', {}, '内容数据与资产引用'),
      h('li', {}, '场景规则语法与平台校验')
    )
  ));
  else {
    card.appendChild(h('div', { class: 'row wrap', style: { marginTop: '8px' } },
      h('span', { class: 'pill ' + (r.errors ? 'bad' : 'ok') }, r.ok ? '通过' : r.errors + ' 项错误'),
      h('span', { class: 'pill' }, (r.warnings || 0) + ' 警告'),
      ruleCountText(r.ruleCounts) ? h('span', { class: 'pill' }, ruleCountText(r.ruleCounts)) : null,
      h('span', { class: 'hint' }, fmtTime(r.checkedAt))
    ));
    const list = h('div', { style: { marginTop: '8px', maxHeight: '210px', overflow: 'auto' } });
    for (const c of (r.checks || [])) {
      list.appendChild(h('div', { class: 'check-row' },
        h('span', { class: 'dot ' + (c.level === 'error' ? 'error' : c.level === 'warn' ? 'warn' : 'ok') }),
        h('div', {}, h('span', { class: 'cm' }, c.message), h('span', { class: 'cc' }, c.code || ''))
      ));
    }
    card.appendChild(list);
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
function showPreview(url) {
  if (!state.previewOpen) openPreviewOverlay();
  state.previewUrl = url;
  const frame = $('#pv-frame');
  if (frame) frame.src = previewHref(url);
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
  if (back && typeof back.focus === 'function' && document.contains(back)) setTimeout(() => back.focus(), 0);
}
function previewCurrent(run, slug, token) {
  return run === state.previewToken && slug === state.slug && token === state.token;
}
async function openPreview(force = false, btn = null) {
  if (!state.slug) { toast('先选择项目', true); return; }
  if (state.pending.preview) return;
  if (anyPending()) { toast('正在构建 / 检查，完成后再预览', true); return; }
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
      showPreview(info.url);
      toast('预览已就绪（缓存）');
      return;
    }
    label.textContent = '首次生成预览，约 10–20 秒…';
    const r = await api('/mmd/api/project/' + encodeURIComponent(slug) + '/preview', { method: 'POST', body: { force } });
    if (!previewCurrent(run, slug, token)) return;
    if (state.summary) state.summary.built = true;
    showPreview(r.url);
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
  renderOverview, doBuild, doCheck, doPreview, openPreview, hidePreview, setPreviewViewport, previewHref
};
