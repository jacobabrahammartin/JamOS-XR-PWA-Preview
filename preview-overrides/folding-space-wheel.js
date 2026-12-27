/*
 * JamOS XR PWA Preview only — semantic wheel/background compositor.
 *
 * The source branch remains the authority for navigation. This adapter watches
 * the source branch's committed browsing/selection mutations and feeds one
 * shared visual surface. Keyboard text input is intentionally not observed.
 */

(() => {
  'use strict';

  // #region Presentation contracts
  const SELECTORS = Object.freeze({
    root: '#jamos-web-search-card-rail',
    deck: '.jamos-search-rail-deck',
    viewport: '.jamos-search-rail-viewport',
    card: '.jamos-search-result-card',
    browsing: '.jamos-search-result-card.is-browsing',
    active: '.jamos-search-result-card.is-active'
  });

  const STATES = Object.freeze({
    MISSING: 'missing',
    HIDDEN: 'hidden',
    PEEK: 'peek',
    MANUAL_WHEEL: 'manual-wheel',
    INACTIVE: 'inactive'
  });

  const resolveState = root => {
    const stateKey = [
      root ? 'root' : 'missing',
      root?.hidden === false ? 'visible' : 'hidden',
      root?.dataset?.interfacePeek ?? 'unset',
      root?.dataset?.manualWheel ?? 'unset'
    ].join('|');

    switch (stateKey) {
      case 'missing|hidden|unset|unset':
      case 'missing|visible|unset|unset':
        return STATES.MISSING;
      case 'root|hidden|false|true':
      case 'root|hidden|true|true':
        return STATES.HIDDEN;
      case 'root|visible|true|true':
        return STATES.PEEK;
      case 'root|visible|false|true':
        return STATES.MANUAL_WHEEL;
      default:
        return STATES.INACTIVE;
    }
  };

  const directionName = delta => ({
    '-1': 'backward',
    '0': 'settle',
    '1': 'forward'
  }[String(Math.sign(delta))] ?? 'settle');

  const readFocus = deck => {
    const card = deck?.querySelector(SELECTORS.browsing)
      ?? deck?.querySelector(SELECTORS.active);
    const index = Number(card?.dataset?.resultIndex);
    return Object.freeze({
      card,
      index: Number.isFinite(index) ? index : null
    });
  };

  const readPulsePosition = (root, card) => {
    const rootRect = root.getBoundingClientRect();
    const cardRect = card?.getBoundingClientRect?.();
    const x = cardRect?.width > 0
      ? ((cardRect.left + cardRect.width * .5 - rootRect.left) / Math.max(1, rootRect.width)) * 100
      : 50;
    const y = cardRect?.height > 0
      ? ((cardRect.top + cardRect.height * .5 - rootRect.top) / Math.max(1, rootRect.height)) * 100
      : 50;
    return Object.freeze({
      x: Math.max(18, Math.min(82, x)),
      y: Math.max(18, Math.min(82, y))
    });
  };

  const readInlineNumber = (card, property, fallback = 0) => {
    const value = Number.parseFloat(card?.style?.getPropertyValue(property));
    return Number.isFinite(value) ? value : fallback;
  };

  const resolveWheelEdge = (card, deckRect) => {
    const cardRect = card.getBoundingClientRect();
    const deckCenter = deckRect.top + deckRect.height * .5;
    const cardCenter = cardRect.top + cardRect.height * .5;
    const normalized = (cardCenter - deckCenter) / Math.max(1, deckRect.height * .5);
    return normalized <= -.34 ? 'top' : normalized >= .34 ? 'bottom' : 'middle';
  };

  const syncCardContours = runtime => {
    const cards = Array.from(runtime.deck?.querySelectorAll(SELECTORS.card) ?? []);
    const deckRect = runtime.deck?.getBoundingClientRect?.();
    const layout = runtime.root.dataset.layout ?? 'rail';
    const validDeck = deckRect?.width > 0 && deckRect?.height > 0;

    validDeck && cards.forEach((card, index) => {
      const fullGridRow = layout === 'grid' && cards.length % 2 === 1 && index === cards.length - 1;
      const side = layout === 'grid' && !fullGridRow
        ? index % 2 === 0 ? 'left' : 'right'
        : 'full';
      const edge = resolveWheelEdge(card, deckRect);
      const baseTilt = readInlineNumber(card, '--portrait-wheel-tilt');
      const baseDepth = readInlineNumber(card, '--portrait-wheel-z', 48);
      const baseTurn = readInlineNumber(card, '--portrait-grid-turn');
      const amplifiedDepth = 48 + (baseDepth - 48) * 1.18;

      card.dataset.wheelEdge = edge;
      card.dataset.wheelSide = side;
      card.style.setProperty('--pwa-wheel-tilt', `${(baseTilt * 1.2).toFixed(2)}deg`);
      card.style.setProperty('--pwa-wheel-z', `${amplifiedDepth.toFixed(2)}px`);
      card.style.setProperty('--pwa-grid-turn', `${(baseTurn * 1.35).toFixed(2)}deg`);
    });
  };
  // #endregion

  // #region Shared compositor
  const createSurface = () => {
    const surface = document.createElement('div');
    surface.className = 'jamos-pwa-folding-space';
    surface.setAttribute('aria-hidden', 'true');
    surface.innerHTML = [
      '<span class="jamos-pwa-folding-space__surface"></span>',
      '<span class="jamos-pwa-folding-space__fold"></span>',
      '<span class="jamos-pwa-folding-space__ripple"></span>'
    ].join('');
    return surface;
  };

  const mount = root => {
    const deck = root?.querySelector(SELECTORS.deck);
    const viewport = root?.querySelector(SELECTORS.viewport);
    const surface = root?.querySelector('.jamos-pwa-folding-space') ?? createSurface();
    const state = resolveState(root);

    switch (state) {
      case STATES.MISSING:
        return null;
      case STATES.MANUAL_WHEEL:
      case STATES.PEEK:
      case STATES.HIDDEN:
      case STATES.INACTIVE:
        root.contains(surface) || root.prepend(surface);
        break;
      default:
        return null;
    }

    const runtime = {
      root,
      deck,
      viewport,
      surface,
      lastIndex: null,
      pulse: 'a',
      rootObserver: null,
      deckObserver: null,
      resizeObserver: null
    };

    const setVisibleState = nextState => {
      const visible = nextState === STATES.MANUAL_WHEEL;
      runtime.surface.dataset.state = visible ? 'active' : 'idle';
      runtime.root.dataset.pwaSpaceState = visible ? 'active' : 'idle';
      runtime.root.style.setProperty('--jamos-space-surface-opacity', visible ? '.78' : '0');
    };

    const syncGeometry = () => {
      const rect = runtime.root.getBoundingClientRect();
      runtime.root.style.setProperty('--jamos-space-aspect', (rect.width / Math.max(1, rect.height)).toFixed(4));
    };

    const pulse = (focus, delta, kind = 'navigation') => {
      const position = readPulsePosition(runtime.root, focus.card);
      const direction = Math.sign(delta);
      const energy = kind === 'contact' ? .42 : direction === 0 ? .24 : .9;
      runtime.pulse = runtime.pulse === 'a' ? 'b' : 'a';
      runtime.root.dataset.spacePulse = runtime.pulse;
      runtime.root.dataset.spaceDirection = directionName(delta);
      runtime.root.dataset.spaceSignal = kind;
      runtime.root.style.setProperty('--jamos-space-pulse-x', `${position.x.toFixed(2)}%`);
      runtime.root.style.setProperty('--jamos-space-pulse-y', `${position.y.toFixed(2)}%`);
      runtime.root.style.setProperty('--jamos-space-flow-x', String((direction * .82).toFixed(3)));
      runtime.root.style.setProperty('--jamos-space-flow-y', String((direction * .64).toFixed(3)));
      runtime.root.style.setProperty('--jamos-space-energy', energy.toFixed(3));
    };

    const syncFocus = kind => {
      const focus = readFocus(runtime.deck);
      const delta = focus.index === null || runtime.lastIndex === null
        ? 0
        : Math.max(-1, Math.min(1, focus.index - runtime.lastIndex));
      runtime.lastIndex = focus.index ?? runtime.lastIndex;
      setVisibleState(resolveState(runtime.root));
      syncCardContours(runtime);
      pulse(focus, delta, kind);
    };

    const isNavigationMutation = records => records.some(record => {
      const attribute = record.attributeName;
      return record.type === 'childList'
        || attribute === 'class'
        || attribute === 'data-result-index'
        || attribute === 'aria-current';
    });

    runtime.rootObserver = new MutationObserver(() => {
      syncFocus('layout');
    });
    runtime.rootObserver.observe(runtime.root, {
      attributes: true,
      attributeFilter: ['hidden', 'data-interface-peek', 'data-manual-wheel', 'data-layout', 'data-orientation']
    });

    runtime.deckObserver = new MutationObserver(records => {
      isNavigationMutation(records) && syncFocus('navigation');
    });
    runtime.deckObserver.observe(runtime.deck, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'data-result-index', 'aria-current']
    });

    runtime.resizeObserver = new ResizeObserver(() => {
      syncGeometry();
      syncCardContours(runtime);
    });
    runtime.resizeObserver.observe(runtime.root);

    runtime.deck.addEventListener('pointerdown', event => {
      const card = event.target?.closest?.(SELECTORS.card);
      card && pulse(Object.freeze({ card, index: Number(card.dataset.resultIndex) }), 0, 'contact');
    }, { passive: true });

    syncGeometry();
    syncFocus('settle');
    return runtime;
  };
  // #endregion

  // #region Lifecycle attachment
  let runtime = null;

  const attach = () => {
    const root = document.querySelector(SELECTORS.root);
    const next = runtime ?? mount(root);
    runtime = next ?? runtime;
    return runtime;
  };

  const rootDiscovery = new MutationObserver(() => {
    runtime ??= attach();
    runtime && rootDiscovery.disconnect();
  });
  rootDiscovery.observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener('DOMContentLoaded', attach, { once: true });
  queueMicrotask(attach);
  // #endregion
})();
