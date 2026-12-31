/**
 * JamOS XR Browser - discrete directional intent for the flat Quest panel.
 * One physical neutral-to-deflected gesture emits at most one step.
 * Continuous presentation and card selection are owned elsewhere.
 */
const DEFAULTS = Object.freeze({
  engage: 0.56, release: 0.28, neutralStableMs: 65,
  gridDominance: 1.20, railVerticalRejection: 1.10,
});
const axis = value => Number.isFinite(Number(value))
  ? Math.max(-1, Math.min(1, Number(value))) : 0;
const idle = (phase, source = 'none', held = null) => Object.freeze({
  axisX: 0, axisY: 0,
  leaseActive: phase === 'held' || phase === 'settling',
  leaseAxis: held?.axis ?? 'none',
  leaseDirection: held?.direction ?? 0,
  sourceHand: held?.hand ?? null,
  sourceAxis: source,
  phase,
});

/** Lock a physical X/Y pair after meaningful motion; never transpose Y into X. */
export function resolveXRBrowserAxisPair(axes, lockedPair = null) {
  const primary = { x: axis(axes?.[0]), y: axis(axes?.[1]) };
  const secondary = { x: axis(axes?.[2]), y: axis(axes?.[3]) };
  const a = Math.abs(primary.x) + Math.abs(primary.y);
  const b = Math.abs(secondary.x) + Math.abs(secondary.y);
  const hasSecondary = Number.isFinite(Number(axes?.[2])) || Number.isFinite(Number(axes?.[3]));
  const meaningful = Math.max(a, b) > 0.08;
  const selected = lockedPair === 'primary' || lockedPair === 'secondary'
    ? lockedPair : meaningful ? (b >= a ? 'secondary' : 'primary')
    : (hasSecondary ? 'secondary' : 'primary');
  return Object.freeze({
    ...(selected === 'secondary' ? secondary : primary),
    pair: selected, lockedPair: meaningful ? selected : lockedPair,
  });
}

/** No repeat timers, rounded indices, or cyclic fallbacks. */
export class XRBrowserDiscreteNavigationGesture {
  #config;
  #phase = 'await-neutral';
  #neutralSinceMs = null;
  #held = null;
  #lastTimeMs = 0;

  constructor(config = {}) {
    this.#config = Object.freeze({ ...DEFAULTS, ...config });
    if (!(this.#config.release >= 0 && this.#config.release < this.#config.engage
      && this.#config.engage <= 1)) {
      throw new RangeError('Invalid XR Browser joystick engage/release thresholds');
    }
  }

  suspend(reason = 'surface-handoff') {
    this.#phase = 'await-neutral';
    this.#held = null;
    this.#neutralSinceMs = null;
    return idle(this.#phase, reason);
  }

  getSnapshot() {
    return Object.freeze({
      phase: this.#phase,
      held: this.#held && { ...this.#held },
      neutralSinceMs: this.#neutralSinceMs,
      lastTimeMs: this.#lastTimeMs,
    });
  }

  #candidate(x, y, layout) {
    const absX = Math.abs(x), absY = Math.abs(y);
    if (layout === 'rail') {
      return absX >= this.#config.engage
        && absX >= absY * this.#config.railVerticalRejection
        ? { axis: 'x', direction: Math.sign(x) } : null;
    }
    const xr = absX >= this.#config.engage, yr = absY >= this.#config.engage;
    if (!xr && !yr) return null;
    const selected = xr && yr
      ? (absX > absY * this.#config.gridDominance ? 'x'
        : absY > absX * this.#config.gridDominance ? 'y'
        : absY >= absX ? 'y' : 'x')
      : xr ? 'x' : 'y';
    return { axis: selected, direction: Math.sign(selected === 'x' ? x : y) };
  }

  sample({ x = 0, y = 0, hand = null, layout = 'rail',
    allNeutral = null, timeMs = 0 } = {}) {
    const now = Number(timeMs);
    if (!Number.isFinite(now) || now < this.#lastTimeMs) return this.suspend('clock-reset');
    this.#lastTimeMs = now;
    const rawX = axis(x), rawY = axis(y);
    const neutral = allNeutral == null
      ? Math.max(Math.abs(rawX), Math.abs(rawY)) <= this.#config.release
      : allNeutral === true;

    switch (this.#phase) {
      case 'await-neutral':
      case 'settling':
        if (!neutral) {
          this.#neutralSinceMs = null;
          if (this.#phase === 'settling') this.#phase = 'held';
          return idle(this.#phase, 'requires-neutral', this.#held);
        }
        this.#neutralSinceMs ??= now;
        if (now - this.#neutralSinceMs >= this.#config.neutralStableMs) {
          this.#phase = 'ready';
          this.#held = null;
          this.#neutralSinceMs = null;
        }
        return idle(this.#phase, 'neutral-stability');
      case 'held':
        if (neutral) {
          this.#phase = 'settling';
          this.#neutralSinceMs = now;
        }
        return idle(this.#phase, 'one-step-latch', this.#held);
      case 'ready': {
        const candidate = this.#candidate(rawX, rawY, layout);
        if (!candidate || !hand) return idle(this.#phase, 'no-cardinal-intent');
        this.#held = Object.freeze({ hand, ...candidate });
        this.#phase = 'held';
        return Object.freeze({
          axisX: candidate.axis === 'x' ? candidate.direction : 0,
          axisY: candidate.axis === 'y' ? candidate.direction : 0,
          leaseActive: true,
          leaseAxis: candidate.axis, leaseDirection: candidate.direction,
          sourceHand: hand, sourceAxis: candidate.axis, phase: this.#phase,
        });
      }
      default:
        return this.suspend('unexpected-phase');
    }
  }
}
