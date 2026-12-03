/* ui-phone-music —— SBK 3.0 手机「音乐播放器」子应用（黑胶唱针动画、拖拽进度、随机/单曲循环、CSP 容错）。
   依赖 core.js、ui.js 与 ui-phone.js；向 SBK.ui.phone.app 注册 music。
   坑：音频标签走 new W.Audio()（绝不走 SBK.dom.h），播放失败静默回落暂停并轻提示。
*/
(function (W) {
  'use strict';
  var SBK = W.SBK, ph = SBK && SBK.ui && SBK.ui.phone;
  if (!SBK || !SBK.claim || !ph || typeof ph.app !== 'function' || !ph._kit) {
    (W.console && W.console.warn) && W.console.warn('[SBK] ui-phone-music.js loaded before ui-phone.js');
    return;
  }
  if (!SBK.claim('ui-phone-music')) return;

  var d = W.document, h = SBK.dom.h, k = ph._kit, stop = SBK._uiKit.stop;
  var CSS_ID = 'sbk-phm-css';
  var CSS = [
    '.sbk-phm-bd{display:flex;flex-direction:column;overflow:hidden;padding:10px 14px 16px}',
    '.sbk-phm-box{flex:0 0 auto;display:flex;flex-direction:column;align-items:center}',
    '.sbk-phm-cov{position:relative;width:196px;max-width:74%;aspect-ratio:1;border-radius:22px;border:1px solid var(--sbk-line);background:radial-gradient(circle at 30% 25%,color-mix(in srgb,var(--chat-accent) 22%,transparent),var(--sbk-lift));display:flex;align-items:center;justify-content:center;overflow:hidden;box-shadow:0 16px 34px rgba(0,0,0,.22)}',
    '.sbk-phm-vinyl{position:relative;width:74%;height:74%;border-radius:50%;border:1px solid var(--sbk-line);display:flex;align-items:center;justify-content:center;overflow:hidden;animation:sbkPhmSpin 9s linear infinite;animation-play-state:paused;' +
      'background:repeating-radial-gradient(circle at 50% 50%,color-mix(in srgb,var(--chat-text) 9%,transparent) 0 1px,transparent 1px 5px),radial-gradient(circle at 35% 30%,color-mix(in srgb,var(--chat-accent) 26%,var(--chat-surface)),var(--chat-bg))}',
    '.sbk-phm--play .sbk-phm-vinyl{animation-play-state:running}',
    '.sbk-phm-vinyl::after{content:"";width:22%;height:22%;border-radius:50%;background:var(--chat-accent);box-shadow:0 0 0 6px color-mix(in srgb,var(--chat-surface) 75%,transparent);position:relative;z-index:2}',
    '.sbk-phm-vimg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.82}',
    '.sbk-phm-arm{position:absolute;top:10px;right:18px;width:4px;height:66px;border-radius:99px;background:color-mix(in srgb,var(--chat-text) 72%,transparent);transform-origin:50% 6px;transform:rotate(-28deg);transition:transform .5s cubic-bezier(.32,.88,.24,1);z-index:3;pointer-events:none}',
    '.sbk-phm-arm::before{content:"";position:absolute;top:-4px;left:-4px;width:12px;height:12px;border-radius:50%;background:var(--chat-surface);border:2px solid var(--chat-accent)}',
    '.sbk-phm--play .sbk-phm-arm{transform:rotate(12deg)}',
    '.sbk-phm-ti{margin-top:12px;font-size:16px;font-weight:700;color:var(--chat-text);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sbk-phm-art{margin-top:3px;font-size:11.5px;color:var(--chat-text-muted)}',
    '.sbk-phm-barw{width:100%;margin-top:12px;padding:8px 0;cursor:pointer;touch-action:none}',
    '.sbk-phm-bar{position:relative;height:4px;border-radius:99px;background:var(--sbk-track)}',
    '.sbk-phm-fill{height:100%;width:0;border-radius:99px;background:var(--chat-accent);position:relative}',
    '.sbk-phm-fill::after{content:"";position:absolute;right:-4px;top:50%;width:9px;height:9px;margin-top:-4.5px;border-radius:50%;background:var(--chat-accent);box-shadow:0 0 0 2px var(--chat-surface)}',
    '.sbk-phm-tms{width:100%;display:flex;justify-content:space-between;font-size:10px;color:var(--chat-text-muted);margin-top:2px}',
    '.sbk-phm-ctls{display:flex;align-items:center;justify-content:center;gap:10px;margin-top:8px}',
    '.sbk-phm-ctl,.sbk-phm-play{appearance:none;border:0;background:transparent;color:var(--chat-text-muted);cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0}',
    '.sbk-phm-ctl{width:34px;height:34px;border-radius:50%;transition:color .15s,background .15s}.sbk-phm-ctl .sbk-ico{width:17px;height:17px}',
    '.sbk-phm-ctl:hover{color:var(--chat-text)}.sbk-phm-ctl--on{color:var(--chat-accent);background:color-mix(in srgb,var(--chat-accent) 14%,transparent)}',
    '.sbk-phm-play{width:46px;height:46px;border-radius:50%;border:1px solid var(--sbk-line);background:var(--sbk-lift);color:var(--chat-accent);box-shadow:0 8px 18px rgba(0,0,0,.18)}',
    '.sbk-phm-play .sbk-ico{width:20px;height:20px}.sbk-phm--play .sbk-phm-play{background:var(--chat-accent);border-color:var(--chat-accent);color:var(--sbk-on-accent,#fff)}',
    '.sbk-phm-plist{flex:1 1 auto;min-height:0;overflow-y:auto;margin-top:12px;border-top:1px solid var(--sbk-line);padding-top:4px}',
    '.sbk-phm-prow{appearance:none;width:100%;border:0;border-bottom:1px solid var(--sbk-line);background:transparent;color:var(--chat-text-muted);display:flex;align-items:center;gap:8px;padding:8px 4px;font:inherit;font-size:12px;text-align:left;cursor:pointer}',
    '.sbk-phm-prow:hover{color:var(--chat-text)}.sbk-phm-prow--on{color:var(--chat-accent);font-weight:700}',
    '.sbk-phm-pn{width:18px;font-size:10.5px;opacity:.75;flex-shrink:0}.sbk-phm-pt{flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sbk-phm-pd{font-size:10.5px;flex-shrink:0}',
    '@keyframes sbkPhmSpin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}',
    '@media (prefers-reduced-motion:reduce){.sbk-phm-vinyl{animation:none}.sbk-phm-arm,.sbk-phm-ctl{transition:none}}'
  ].join('');

  var audio = null, curCtx = null, boxEl = null, fillEl = null, curEl = null, durEl = null, playEl = null, shufEl = null, repEl = null;

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) return '--:--';
    var s = Math.floor(sec % 60), m = Math.floor(sec / 60);
    return m + ':' + (s < 10 ? '0' + s : s);
  }
  function tracksOf(ctx) {
    var cfg = ctx && ctx.appsCfg && ctx.appsCfg.music;
    return (cfg && Array.isArray(cfg.tracks)) ? cfg.tracks : [];
  }
  function curIdx(ctx) {
    var list = tracksOf(ctx), i = Number(ctx && ctx.state && ctx.state.lastTrack);
    return (!isFinite(i) || i < 0 || i >= list.length) ? 0 : i;
  }
  function isPlaying() { return !!(audio && !audio.paused); }

  function syncPlayState(on) {
    if (boxEl && boxEl.isConnected) boxEl.setAttribute('class', 'sbk-phm-box' + (on ? ' sbk-phm--play' : ''));
    if (playEl && playEl.isConnected) { k.clr(playEl); playEl.appendChild(k.ico(on ? 'pause' : 'play', on ? '❚❚' : '▶')); }
  }
  function syncModeBtns(ctx) {
    if (!ctx || !ctx.state) return;
    if (ctx.state.shuffle && ctx.state.repeatOne) ctx.state.repeatOne = false;
    var sh = !!ctx.state.shuffle, rp = !!ctx.state.repeatOne;
    if (shufEl && shufEl.isConnected) shufEl.setAttribute('class', 'sbk-phm-ctl' + (sh ? ' sbk-phm-ctl--on' : ''));
    if (repEl && repEl.isConnected) repEl.setAttribute('class', 'sbk-phm-ctl' + (rp ? ' sbk-phm-ctl--on' : ''));
  }
  function paintProgress() {
    if (!audio) return;
    var dur = audio.duration;
    if (fillEl && fillEl.isConnected) fillEl.style.width = (isFinite(dur) && dur > 0 ? Math.min(100, audio.currentTime / dur * 100) : 0) + '%';
    if (curEl && curEl.isConnected) curEl.textContent = fmtTime(audio.currentTime);
    if (durEl && durEl.isConnected && isFinite(dur) && dur > 0) durEl.textContent = fmtTime(dur);
  }

  function ensureAudio() {
    if (audio) return audio;
    audio = new W.Audio();
    audio.preload = 'auto';
    audio.style.display = 'none';
    try { d.body && d.body.appendChild(audio); } catch (e) {}
    audio.addEventListener('timeupdate', paintProgress);
    audio.addEventListener('loadedmetadata', paintProgress);
    audio.addEventListener('play', function () { syncPlayState(true); });
    audio.addEventListener('pause', function () { syncPlayState(false); });
    audio.addEventListener('ended', function () {
      if (!curCtx) return;
      if (curCtx.state.repeatOne) {
        try { audio.currentTime = 0; } catch (e) {}
        safePlay(curCtx, audio.src);
      } else {
        playIndex(curCtx, pickIndex(curCtx, curIdx(curCtx), 1));
      }
    });
    audio.addEventListener('error', function () {
      syncPlayState(false);
      if (curCtx) curCtx.toast('音频暂不可播放');
    });
    return audio;
  }

  function safePlay(ctx, src) {
    try {
      var p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(function () {
          if (audio && audio.src === src) syncPlayState(false);
          if (ctx) ctx.toast('音频暂不可播放');
        });
      }
    } catch (e) { syncPlayState(false); if (ctx) ctx.toast('音频暂不可播放'); }
  }

  function pickIndex(ctx, from, step) {
    var list = tracksOf(ctx);
    if (list.length <= 1) return 0;
    if (ctx.state.shuffle && step !== 0) {
      var n = from, g = 0;
      while (n === from && g++ < 30) n = Math.floor(Math.random() * list.length);
      return n;
    }
    return ((from + step) % list.length + list.length) % list.length;
  }

  function playIndex(ctx, i) {
    curCtx = ctx;
    var list = tracksOf(ctx);
    if (!list.length) return;
    var idx = ((i % list.length) + list.length) % list.length, t = list[idx];
    ctx.state.lastTrack = idx; ctx.save(false);
    var src = t && (t.audio || t.src);
    if (!k.safeUrl(src)) { ctx.render(); ctx.toast('该曲目暂无可用音频'); return; }
    ensureAudio();
    audio.src = src;
    try { audio.load(); } catch (e) {}
    ctx.render();
    syncPlayState(true);
    safePlay(ctx, src);
  }

  function togglePlay(ctx, i) {
    curCtx = ctx;
    var list = tracksOf(ctx);
    if (!list.length) return;
    var t = list[i], src = t && (t.audio || t.src);
    if (!k.safeUrl(src)) { ctx.toast('该曲目暂无可用音频'); return; }
    ensureAudio();
    if (audio.src !== src) { playIndex(ctx, i); return; }
    if (!audio.paused) { audio.pause(); syncPlayState(false); }
    else { syncPlayState(true); safePlay(ctx, src); }
  }

  function bindSeek(wrap, bar) {
    var drag = false;
    function ready() { return !!(audio && isFinite(audio.duration) && audio.duration > 0); }
    function seek(ev) {
      if (!ready()) return;
      var r = bar.getBoundingClientRect();
      if (!r.width) return;
      var p = Math.max(0, Math.min(1, ((ev.clientX || 0) - r.left) / r.width));
      if (fillEl && fillEl.isConnected) fillEl.style.width = (p * 100) + '%';
      if (curEl && curEl.isConnected) curEl.textContent = fmtTime(p * audio.duration);
      try { audio.currentTime = p * audio.duration; } catch (e) {}
    }
    wrap.addEventListener('pointerdown', function (e) { if (!ready()) return; drag = true; try { wrap.setPointerCapture(e.pointerId); } catch (er) {} seek(e); e.preventDefault(); });
    wrap.addEventListener('pointermove', function (e) { if (drag) seek(e); });
    function end(e) { if (!drag) return; drag = false; try { wrap.releasePointerCapture(e.pointerId); } catch (er) {} paintProgress(); }
    wrap.addEventListener('pointerup', end); wrap.addEventListener('pointercancel', end);
  }

  function renderMusic(ctx) {
    curCtx = ctx;
    k.injectStyle(CSS_ID, CSS);
    var cfg = ctx.appsCfg.music && typeof ctx.appsCfg.music === 'object' ? ctx.appsCfg.music : {};
    var sh = ctx.appShell(String(cfg.title || '音乐'));
    sh.body.setAttribute('class', 'sbk-ph-bd sbk-phm-bd');
    var list = tracksOf(ctx);
    if (!list.length) { sh.body.appendChild(k.empty('暂无曲目')); return; }

    var idx = curIdx(ctx), t = list[idx];
    var vinyl = h('div', { 'class': 'sbk-phm-vinyl' }, k.safeUrl(t.cover) ? [h('img', { 'class': 'sbk-phm-vimg', src: t.cover, alt: t.title || '' })] : []);
    var cov = h('div', { 'class': 'sbk-phm-cov' }, [vinyl, h('div', { 'class': 'sbk-phm-arm' })]);

    fillEl = h('div', { 'class': 'sbk-phm-fill' });
    var bar = h('div', { 'class': 'sbk-phm-bar' }, [fillEl]), barWrap = h('div', { 'class': 'sbk-phm-barw' }, [bar]);
    bindSeek(barWrap, bar);
    curEl = h('span', null, '0:00');
    durEl = h('span', null, String(t.duration || '--:--'));

    shufEl = k.btn('sbk-phm-ctl', [k.ico('shuffle', '⇄')], function () {
      ctx.state.shuffle = !ctx.state.shuffle; if (ctx.state.shuffle) ctx.state.repeatOne = false;
      ctx.save(false); syncModeBtns(ctx); ctx.toast(ctx.state.shuffle ? '随机播放：开' : '随机播放：关');
    }, '随机播放');
    repEl = k.btn('sbk-phm-ctl', [k.ico('repeat', '↻')], function () {
      ctx.state.repeatOne = !ctx.state.repeatOne; if (ctx.state.repeatOne) ctx.state.shuffle = false;
      ctx.save(false); syncModeBtns(ctx); ctx.toast(ctx.state.repeatOne ? '单曲循环：开' : '单曲循环：关');
    }, '单曲循环');
    playEl = k.btn('sbk-phm-play', [k.ico('play', '▶')], function () { togglePlay(ctx, curIdx(ctx)); }, '播放/暂停');

    boxEl = h('div', { 'class': 'sbk-phm-box' }, [
      cov,
      h('div', { 'class': 'sbk-phm-ti' }, String(t.title || '—')),
      h('div', { 'class': 'sbk-phm-art' }, String(t.artist || '')),
      barWrap,
      h('div', { 'class': 'sbk-phm-tms' }, [curEl, durEl]),
      h('div', { 'class': 'sbk-phm-ctls' }, [
        shufEl,
        k.btn('sbk-phm-ctl', [k.ico('prev', '⏮')], function () { playIndex(ctx, pickIndex(ctx, curIdx(ctx), -1)); }, '上一首'),
        playEl,
        k.btn('sbk-phm-ctl', [k.ico('skip', '⏭')], function () { playIndex(ctx, pickIndex(ctx, curIdx(ctx), 1)); }, '下一首'),
        repEl
      ])
    ]);
    sh.body.appendChild(boxEl);

    var pl = h('div', { 'class': 'sbk-phm-plist' });
    list.forEach(function (tr, i) {
      pl.appendChild(k.btn('sbk-phm-prow' + (i === idx ? ' sbk-phm-prow--on' : ''), [
        h('span', { 'class': 'sbk-phm-pn' }, String(i + 1)),
        h('span', { 'class': 'sbk-phm-pt' }, String(tr.title || '—')),
        tr.duration ? h('span', { 'class': 'sbk-phm-pd' }, String(tr.duration)) : null
      ].filter(Boolean), function () { playIndex(ctx, i); }));
    });
    sh.body.appendChild(pl);
    syncPlayState(isPlaying());
    syncModeBtns(ctx);
    paintProgress();
  }

  SBK.on('switch', function () { if (audio && !audio.paused) audio.pause(); });
  ph.app('music', { defaultTitle: '音乐', defaultIcon: 'music', render: renderMusic });
  SBK.log('ui-phone-music 3.0 ready');
})(typeof window !== 'undefined' ? window : globalThis);
