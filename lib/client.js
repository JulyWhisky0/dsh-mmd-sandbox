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
        allow: 'autoplay; clipboard-read; clipboard-write; fullscreen',
        style: {
          width: '100%',
          height: '100%',
          minHeight: 0,
          border: 0,
          display: 'block',
          background: '#111214'
        }
      })
    }

    function Panel() { return h(Frame, { src: SRC + '?embed=panel' }) }

    // A full-page conversation view hides the composer, the same way
    // dsh-context's dashboard does: mark the scroll container and drop the
    // composer seat (and width handles) with a scoped style rule. The
    // composer-overlay attribute additionally gives the view area a flex
    // height, so the iframe fills the whole column instead of sitting in a
    // strip above the input box.
    function ensureSurfaceStyle() {
      if (typeof document === 'undefined') return
      if (document.getElementById('dsh-mmd-sandbox-surface')) return
      const style = document.createElement('style')
      style.id = 'dsh-mmd-sandbox-surface'
      style.textContent = [
        '[data-conversation-scroll][data-mmd-surface] > [data-composer-seat]:not(:has([data-approval-key],[data-plan-review-key])) { display: none !important; }',
        '[data-conversation-scroll][data-mmd-surface] > [data-width-handle] { display: none !important; }'
      ].join('\n')
      document.head.appendChild(style)
    }

    function ConversationView() {
      const ref = React.useRef(null)
      React.useEffect(() => {
        ensureSurfaceStyle()
        const scroll = ref.current && ref.current.closest('[data-conversation-scroll]')
        if (!scroll) return undefined
        scroll.setAttribute('data-mmd-surface', '')
        return () => scroll.removeAttribute('data-mmd-surface')
      }, [])
      return h('div', {
        ref,
        'data-conversation-composer-overlay': '',
        style: { height: '100%', flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }
      }, h(Frame, { src: SRC + '?embed=conversation' }))
    }

    function apply(ctx) {
      ctx.slots.inject('conversation.view', () =>
        ctx.slots.register({ name: 'conversation.view', id: PANEL, order: 35, label: () => LABEL }, ConversationView))
      ctx.slots.inject('sidebar.panellist', () =>
        ctx.slots.register({ name: 'sidebar.panellist', id: PANEL, order: 4, label: () => LABEL }, Icon))
      ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL }, Panel))
    }

    return { isPlugin: true, inject: ['slots'], apply }
  }
})
