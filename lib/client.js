window.__ModuleLoader__.load({
  id: 'dsh-mmd-sandbox',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement
    const PANEL = 'mmd-sandbox'
    const SRC = '/mmd/'
    const LABEL = 'MMD 沙盒'

    function Icon(props) {
      const s = (props && props.size) || 18
      return h('svg', { width: s, height: s, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round', strokeLinecap: 'round' },
        h('path', { d: 'M4 5.5h6.5v6H4zM13.5 5.5H20v6h-6.5zM4 12.5h6.5v6H4zM13.5 12.5H20v6h-6.5z' }),
        h('path', { d: 'M7.3 7.8h.1M16.8 7.8h.1M7.3 14.8h.1M16.8 14.8h.1', strokeWidth: 2.4 }))
    }

    function Frame(props) {
      return h('iframe', {
        src: props && props.src ? props.src : SRC,
        title: LABEL,
        allow: 'clipboard-read; clipboard-write',
        style: {
          width: '100%',
          height: props && props.view ? 'calc(100vh - 132px)' : '100%',
          minHeight: props && props.view ? '520px' : '0',
          border: 0,
          display: 'block',
          background: '#111214'
        }
      })
    }

    function Panel() { return h(Frame, { src: SRC + '?embed=panel' }) }
    function ConversationView() { return h(Frame, { src: SRC + '?embed=conversation', view: true }) }

    function apply(ctx) {
      ctx.slots.inject('conversation.view', () =>
        ctx.slots.register({ name: 'conversation.view', id: PANEL, order: 35, label: () => LABEL }, ConversationView))
      ctx.slots.inject('sidebar.panellist', () =>
        ctx.slots.register({ name: 'sidebar.panellist', id: PANEL, order: 4, label: () => LABEL }, Icon))
      ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL }, Panel))
      ctx.effect(() => {
        const onMessage = (event) => {
          if (event.origin !== window.location.origin) return
          const data = event.data
          if (!data || data.type !== 'mmd:open-preview' || typeof data.url !== 'string') return
          let url
          try { url = new URL(data.url, window.location.origin).href } catch { return }
          try {
            const right = ctx.get('sidebarRight')
            if (right && typeof right.openTab === 'function') right.openTab('browser', { params: { url } })
          } catch {}
        }
        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
      })
    }

    return { isPlugin: true, inject: ['slots'], apply }
  }
})
