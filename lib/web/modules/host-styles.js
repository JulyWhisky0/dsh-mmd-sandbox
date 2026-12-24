import {
  $, state, app, h, clear, captureScroll, restoreScroll, toast, readErrorText, beginViewWork, viewWorkCurrent, endViewWork, viewState, markDirty, api, problemRows, busy, infoTip, showError
} from './core.js';
import { openPreview } from './overview.js';

function snippetForRoot(root) {
  if (root.name === 'summary') {
    return [
      '/* ' + root.title + '（根直接挂在 .summary-sheet 上） */',
      '[data-host="summary"] {',
      '  background: #1b1d24;',
      '  color: #eef0f5;',
      '  border-color: #323643;',
      '}',
      ''
    ].join('\n');
  }
  return [
    '/* ' + root.title + (root.note ? ' · ' + root.note : '') + ' */',
    '[data-host="' + root.name + '"] {',
    '  background: #1b1d24;',
    '  color: #eef0f5;',
    '  border-color: #323643;',
    '}',
    ''
  ].join('\n');
}

async function renderHostStylesView(view, subHeader) {
  const seq = beginViewWork();
  clear(view);
  view.appendChild(subHeader);
  const body = h('div', { class: 'view-state loading', role: 'status' }, h('span', { class: 'loading', 'aria-hidden': 'true' }), '正在读取宿主弹窗换肤配置…');
  view.appendChild(body);
  try {
    const data = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/host-styles');
    if (!viewWorkCurrent(seq)) return;
    state.hostStyleData = data;
    state.hostStyleCss = data.css || '';
    state.hostStyleEnabled = data.enabled === true;
    state.hostStyleDirty = false;
    drawHostStyles(view, subHeader);
  } catch (e) {
    if (!viewWorkCurrent(seq)) return;
    viewState('error', '读取宿主样式失败', readErrorText(e), [
      { label: '重试', class: 'primary small', onClick: () => renderHostStylesView(view, subHeader) },
      { label: '返回概览', class: 'ghost small', onClick: () => app.switchTab('overview', true) }
    ]);
  } finally { endViewWork(seq); }
}

function drawHostStyles(view, subHeader, opts = {}) {
  const scroll = opts.preserveScroll === false ? null : captureScroll(view);
  clear(view);
  view.appendChild(subHeader);
  const data = state.hostStyleData || {};
  const catalog = data.catalog || { groups: [], excluded: [], totalRoots: 21 };
  const styledSet = new Set(data.styledRoots || []);
  let validateTimer = null;

  const diagHost = h('div', { style: { marginTop: '10px' } });
  const renderDiag = (problems, styledRoots, ruleCount) => {
    clear(diagHost);
    const list = Array.isArray(problems) ? problems : [];
    const errs = list.filter((p) => p.level === 'error').length;
    const warns = list.filter((p) => p.level !== 'error').length;
    diagHost.appendChild(h('div', { class: 'row wrap', style: { gap: '8px', marginBottom: list.length ? '8px' : '0' } },
      h('span', { class: 'pill ' + (errs ? 'bad' : (warns ? 'warn' : 'ok')) }, errs ? (errs + ' 项过滤错误') : (warns ? (warns + ' 项警告') : '平铺 CSS 校验通过')),
      h('span', { class: 'pill muted' }, '已覆盖 ' + (styledRoots || []).length + ' / ' + (catalog.totalRoots || 21) + ' 个开放根'),
      h('span', { class: 'hint' }, (ruleCount || 0) + ' 条有效规则')
    ));
    if (list.length) diagHost.appendChild(problemRows(list, 20));
  };

  const ta = h('textarea', {
    class: 'code',
    spellcheck: 'false',
    placeholder: '编写 [data-host="…"] 换肤 CSS，或点左侧开放根插入…',
    value: state.hostStyleCss || ''
  });

  const liveValidate = async () => {
    const slug = state.slug;
    const css = ta.value;
    try {
      const res = await api('/mmd/api/project/' + encodeURIComponent(slug) + '/host-styles', {
        method: 'POST',
        body: { mode: 'validate', css }
      });
      if (slug !== state.slug || state.tab !== 'rules' || state.rulesSection !== 'host-styles') return;
      data.problems = res.problems || [];
      data.styledRoots = res.styledRoots || [];
      data.ruleCount = res.ruleCount || 0;
      renderDiag(data.problems, data.styledRoots, data.ruleCount);
      refreshRootDots(new Set(data.styledRoots));
    } catch {}
  };

  ta.addEventListener('input', () => {
    state.hostStyleCss = ta.value;
    state.hostStyleDirty = true;
    markDirty();
    clearTimeout(validateTimer);
    validateTimer = setTimeout(liveValidate, 350);
  });

  const rootDots = new Map();
  const refreshRootDots = (set) => {
    for (const [name, dot] of rootDots.entries()) {
      const on = set.has(name);
      dot.style.background = on ? 'var(--ok)' : 'var(--dim)';
      dot.title = on ? '当前样式已覆盖' : '未配置样式';
    }
  };

  const insertOrJump = (root) => {
    const marker = '[data-host="' + root.name + '"]';
    const current = ta.value;
    const idx = current.indexOf(marker);
    if (idx >= 0) {
      ta.focus();
      ta.setSelectionRange(idx, idx + marker.length);
      toast('已定位到 ' + marker);
      return;
    }
    const prefix = current && !current.endsWith('\n') ? '\n\n' : (current ? '\n' : '');
    const snippet = snippetForRoot(root);
    ta.value = current + prefix + snippet;
    state.hostStyleCss = ta.value;
    state.hostStyleDirty = true;
    markDirty();
    ta.focus();
    ta.setSelectionRange(ta.value.length - snippet.length, ta.value.length);
    toast('已插入 ' + marker + ' 平铺模板');
    liveValidate();
  };

  const left = h('div', { class: 'card wb-sidebar' });
  left.appendChild(h('div', { class: 'row', style: { marginBottom: '8px' } },
    h('h3', { style: { margin: '0' } }, '开放弹窗根')
  ));
  const groupsBox = h('div', { class: 'wb-list', dataset: { scrollKey: 'host-styles-list' } });
  for (const grp of catalog.groups || []) {
    groupsBox.appendChild(h('div', { class: 'host-group-title' }, grp.label));
    for (const root of grp.roots || []) {
      const on = styledSet.has(root.name);
      const dot = h('span', { class: 'dot', style: { background: on ? 'var(--ok)' : 'var(--dim)' }, title: on ? '当前样式已覆盖' : '未配置样式' });
      rootDots.set(root.name, dot);
      groupsBox.appendChild(h('button', {
        type: 'button',
        class: 'list-item host-root-item',
        title: root.note ? (root.title + ' — ' + root.note) : root.title,
        onclick: () => insertOrJump(root)
      },
        dot,
        h('span', { class: 'nm mono' }, root.name),
        h('span', { class: 'meta' }, root.title.replace(/（.*）$/, ''))
      ));
    }
  }
  left.appendChild(groupsBox);
  if ((catalog.excluded || []).length) {
    left.appendChild(h('details', { class: 'adv-details', style: { marginTop: '10px' } },
      h('summary', {}, '未开放区域（' + catalog.excluded.length + ' 项不可换肤）'),
      h('div', { class: 'hint mono', style: { padding: '6px 2px', lineHeight: '1.6' } }, catalog.excluded.join(' · '))
    ));
  }

  const enableCb = h('input', {
    type: 'checkbox',
    checked: state.hostStyleEnabled,
    onchange: () => {
      state.hostStyleEnabled = enableCb.checked;
      state.hostStyleDirty = true;
      markDirty();
    }
  });

  const saveBtn = h('button', { class: 'primary small', type: 'button' }, '保存样式');
  const saveHostStyles = async (opts = {}) => {
    busy(saveBtn, true, '保存中…');
    try {
      const r = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/host-styles', {
        method: 'POST',
        body: {
          file: data.configEntry || 'styles/host.css',
          css: state.hostStyleCss,
          enabled: state.hostStyleEnabled
        }
      });
      state.hostStyleData = r;
      state.hostStyleCss = r.css || '';
      state.hostStyleEnabled = r.enabled === true;
      state.hostStyleDirty = false;
      markDirty(false);
      renderDiag(r.problems, r.styledRoots, r.ruleCount);
      refreshRootDots(new Set(r.styledRoots || []));
      toast(r.enabled ? '已保存并挂载宿主样式（hostStyles）' : '已保存宿主样式（未启用）');
      if (opts.previewRoot) {
        await openPreview(true, { hostPopup: opts.previewRoot });
      }
    } catch (e) {
      toast('保存失败：' + e.message, true);
      showError('保存宿主样式失败', e.message);
    } finally { busy(saveBtn, false); }
  };
  saveBtn.addEventListener('click', () => saveHostStyles());
  state.saveAction = () => saveHostStyles();

  const applyScaffold = async (preset, btn) => {
    if (ta.value.trim() && !window.confirm('当前编辑器已有样式内容，替换为「' + (preset === 'core' ? '核心 9 根' : '完整 21 根') + '」平铺脚手架？')) return;
    busy(btn, true, '生成中…');
    try {
      const r = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/host-styles', {
        method: 'POST',
        body: { mode: 'scaffold', preset, file: data.configEntry || 'styles/host.css', attach: true, overwrite: true }
      });
      state.hostStyleData = r;
      state.hostStyleCss = r.css || '';
      state.hostStyleEnabled = r.enabled === true;
      state.hostStyleDirty = false;
      markDirty(false);
      ta.value = state.hostStyleCss;
      enableCb.checked = state.hostStyleEnabled;
      renderDiag(r.problems, r.styledRoots, r.ruleCount);
      refreshRootDots(new Set(r.styledRoots || []));
      toast('已生成并启用 ' + (preset === 'core' ? '核心 9 根' : '全部 21 根') + ' 换肤脚手架');
    } catch (e) {
      toast('生成脚手架失败：' + e.message, true);
    } finally { busy(btn, false); }
  };

  const btnCore = h('button', { class: 'small ghost', type: 'button', onclick: (e) => applyScaffold('core', e.currentTarget) }, '核心 9 根模板');
  const btnAll = h('button', { class: 'small ghost', type: 'button', onclick: (e) => applyScaffold('all', e.currentTarget) }, '21 根完整模板');
  const btnPreview = h('button', {
    class: 'small accent',
    type: 'button',
    title: '保存样式、重建预览并直接打开宿主弹窗预览',
    onclick: () => saveHostStyles({ previewRoot: (data.styledRoots && data.styledRoots[0]) || 'summary' })
  }, '保存并预览弹窗');

  const right = h('div', { class: 'card' },
    h('div', { class: 'row wrap', style: { marginBottom: '10px', gap: '8px' } },
      h('h2', { style: { margin: '0', fontSize: '17px' } }, '宿主弹窗换肤'),
      infoTip('每条选择器须以开放的 [data-host="…"] 开头并平铺书写，禁止嵌套、url() 与 :has()。'),
      h('div', { class: 'spacer' }),
      h('label', { class: 'inline-check' }, enableCb, '启用'),
      btnCore,
      btnAll,
      btnPreview,
      saveBtn
    ),
    ta,
    diagHost
  );

  renderDiag(data.problems || [], data.styledRoots || [], data.ruleCount || 0);
  view.appendChild(h('div', { class: 'page-wide split wide' }, left, right));
  restoreScroll(scroll, view);
}

async function renderSbkConfigView(view, subHeader) {
  const seq = beginViewWork();
  clear(view);
  view.appendChild(subHeader);
  view.appendChild(h('div', { class: 'view-state loading', role: 'status' }, h('span', { class: 'loading', 'aria-hidden': 'true' }), '正在读取 SBK 基座配置…'));
  try {
    const res = await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/sbk-config');
    if (!viewWorkCurrent(seq)) return;
    const cfg = res.config || {};
    const modes = {
      status: !(cfg.modes && cfg.modes.status === false),
      chrome: !(cfg.modes && cfg.modes.chrome === false),
      pinned: !!(cfg.modes && cfg.modes.pinned === true),
      choices: !!(cfg.modes && cfg.modes.choices === true)
    };
    const schemaOpt = {
      collapsible: !!(cfg.schema && cfg.schema.collapsible === true),
      collapsed: !!(cfg.schema && cfg.schema.collapsed === true)
    };
    const choicesOpt = {
      tag: (cfg.choices && cfg.choices.tag) || '选项',
      title: (cfg.choices && cfg.choices.title) || '',
      layout: (cfg.choices && cfg.choices.layout === 'grid') ? 'grid' : 'list',
      sendMode: ['confirm', 'append'].includes(cfg.choices?.sendMode) ? cfg.choices.sendMode : 'draft',
      collapsible: !!(cfg.choices && cfg.choices.collapsible === true)
    };
    let statusRenderer = cfg.statusRenderer === 'custom' ? 'custom' : 'sbk';
    let assetsMode = cfg.assets === false ? 'off' : cfg.assets === 'auto' ? 'auto' : (Array.isArray(cfg.assets) ? 'custom' : 'all');

    clear(view);
    view.appendChild(subHeader);

    const mkCheck = (label, checked, onChange) => {
      const cb = h('input', { type: 'checkbox', checked, onchange: () => { onChange(cb.checked); markDirty(); } });
      return h('label', { class: 'inline-check' }, cb, label);
    };

    const rendererSel = h('select', { onchange: (e) => { statusRenderer = e.target.value; markDirty(); } },
      h('option', { value: 'sbk', selected: statusRenderer === 'sbk' }, 'SBK 渲染'),
      h('option', { value: 'custom', selected: statusRenderer === 'custom' }, '自定义规则渲染')
    );
    const assetsSel = h('select', { 'aria-label': '模块装配', onchange: (e) => { assetsMode = e.target.value; syncMode(); markDirty(); } },
      h('option', { value: 'auto', selected: assetsMode === 'auto' }, '自动按需裁剪'),
      h('option', { value: 'off', selected: assetsMode === 'off' }, '关闭 SBK 运行时'),
      h('option', { value: 'all', selected: assetsMode === 'all' }, '全量 36 模块'),
      assetsMode === 'custom' ? h('option', { value: 'custom', selected: true }, '自定义白名单') : null
    );
    const chTag = h('input', { value: choicesOpt.tag, oninput: (e) => { choicesOpt.tag = e.target.value; markDirty(); } });
    const chTitle = h('input', { value: choicesOpt.title, placeholder: '可选行动', oninput: (e) => { choicesOpt.title = e.target.value; markDirty(); } });
    const chLayout = h('select', { onchange: (e) => { choicesOpt.layout = e.target.value; markDirty(); } },
      h('option', { value: 'list', selected: choicesOpt.layout === 'list' }, '单列列表'),
      h('option', { value: 'grid', selected: choicesOpt.layout === 'grid' }, '双列网格')
    );
    const chSend = h('select', { onchange: (e) => { choicesOpt.sendMode = e.target.value; markDirty(); } },
      h('option', { value: 'draft', selected: choicesOpt.sendMode === 'draft' }, '仅填入输入框'),
      h('option', { value: 'append', selected: choicesOpt.sendMode === 'append' }, '追加到输入框'),
      h('option', { value: 'confirm', selected: choicesOpt.sendMode === 'confirm' }, '底部确认后发送')
    );

    const saveBtn = h('button', { class: 'primary small', type: 'button' }, '保存配置');
    const saveCfg = async () => {
      busy(saveBtn, true, '保存中…');
      try {
        const body = assetsMode === 'off' ? { assets: false } : {
          assets: assetsMode === 'custom' ? cfg.assets : assetsMode,
          modes,
          statusRenderer,
          schema: schemaOpt,
          choices: choicesOpt
        };
        await api('/mmd/api/project/' + encodeURIComponent(state.slug) + '/sbk-config', { method: 'POST', body });
        markDirty(false);
        toast('SBK 基座配置已保存，重新构建后生效');
      } catch (e) {
        toast('保存失败：' + e.message, true);
        showError('保存 SBK 配置失败', e.message);
      } finally { busy(saveBtn, false); }
    };
    saveBtn.addEventListener('click', saveCfg);
    state.saveAction = saveCfg;

    const offHint = h('p', { class: 'muted' }, '关闭后保留自定义规则和宿主换肤，跳过默认状态规则。请检查人设和开场白中是否还需要状态块。');
    const card = h('div', { class: 'card' },
      h('div', { class: 'row wrap', style: { marginBottom: '12px' } },
        h('h2', { style: { margin: '0', fontSize: '17px' } }, 'SBK 基座配置'),
        h('div', { class: 'spacer' }),
        saveBtn
      ),
      h('div', { class: 'field' },
        h('label', {}, '启用模式'),
        h('div', { class: 'row wrap', style: { gap: '16px', marginTop: '4px' } },
          mkCheck('气泡状态面板', modes.status, (v) => { modes.status = v; }),
          mkCheck('侧边导轨与阅读设置', modes.chrome, (v) => { modes.chrome = v; }),
          mkCheck('功能栏精简条', modes.pinned, (v) => { modes.pinned = v; }),
          mkCheck('气泡选项栏', modes.choices, (v) => { modes.choices = v; })
        )
      ),
      h('div', { class: 'g2', style: { marginTop: '12px' } },
        h('div', { class: 'field' }, h('label', {}, '状态渲染器'), rendererSel),
        h('div', { class: 'field' }, h('label', {}, '模块装配'), assetsSel)
      ),
      offHint,
      h('div', { class: 'field', style: { marginTop: '12px' } },
        h('label', {}, '面板行为'),
        h('div', { class: 'row wrap', style: { gap: '16px', marginTop: '4px' } },
          mkCheck('允许折叠/展开面板', schemaOpt.collapsible, (v) => { schemaOpt.collapsible = v; }),
          mkCheck('默认折叠', schemaOpt.collapsed, (v) => { schemaOpt.collapsed = v; })
        )
      ),
      h('div', { class: 'field', style: { marginTop: '14px', paddingTop: '12px', borderTop: '1px dashed var(--line)' } },
        h('label', {}, '选项栏配置'),
        h('div', { class: 'g2', style: { marginTop: '6px' } },
          h('div', { class: 'field' }, h('label', {}, '协议标签'), chTag),
          h('div', { class: 'field' }, h('label', {}, '标题'), chTitle),
          h('div', { class: 'field' }, h('label', {}, '布局'), chLayout),
          h('div', { class: 'field' }, h('label', {}, '点击行为'), chSend)
        ),
        h('div', { style: { marginTop: '8px' } },
          mkCheck('支持收起/展开', choicesOpt.collapsible, (v) => { choicesOpt.collapsible = v; })
        )
      )
    );
    function syncMode() {
      const off = assetsMode === 'off';
      offHint.hidden = !off;
      for (const input of card.querySelectorAll('input, select')) {
        if (input !== assetsSel) input.disabled = off;
      }
    }
    syncMode();
    view.appendChild(h('div', { class: 'page-narrow' }, card));
  } catch (e) {
    if (!viewWorkCurrent(seq)) return;
    viewState('error', '读取 SBK 配置失败', readErrorText(e), [
      { label: '重试', class: 'primary small', onClick: () => renderSbkConfigView(view, subHeader) }
    ]);
  } finally { endViewWork(seq); }
}

export { renderHostStylesView, renderSbkConfigView };
