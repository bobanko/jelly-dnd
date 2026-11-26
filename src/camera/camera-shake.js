const DURATION = 0.45,
  IMPULSE = 8,
  MAX_AMPLITUDE = 12,
  PHASE_RATE = 2 * Math.PI * 7;

export class CameraShake {
  constructor({ reducedMotion = false } = {}) {
    this.reducedMotion = reducedMotion;
    this.clear();
  }
  clear() {
    this.strength = 0;
    this.age = 0;
    this.phase = 0;
  }
  get amplitude() {
    const progress = this.age / DURATION;
    return this.strength * (1 - progress * progress * (3 - 2 * progress));
  }
  trigger() {
    if (this.reducedMotion) return;
    this.strength = Math.min(MAX_AMPLITUDE, this.amplitude + IMPULSE);
    this.age = 0;
  }
  step(dt) {
    if (!this.strength) return;
    this.age += dt;
    if (this.age >= DURATION) this.clear();
    else this.phase += dt * PHASE_RATE;
  }
  offset() {
    const amplitude = this.amplitude;
    return [Math.cos(this.phase) * amplitude, Math.sin(this.phase) * amplitude * 0.65];
  }
  camera(base) {
    return this.strength ? { ...base, screenOffset: this.offset() } : base;
  }
}
