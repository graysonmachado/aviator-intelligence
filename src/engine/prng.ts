/**
 * Deterministic, reproducible pseudorandom number generator utilities.
 * Uses SplitMix32 for independent stream seed derivation and Mulberry32 for fast,
 * high-quality 32-bit uniform floats in [0, 1).
 */

export function splitMix32(seed: number): number {
  let z = (seed | 0) + 0x9e3779b9;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
  return (z ^ (z >>> 16)) >>> 0;
}

export function createStreamSeed(baseSeed: number, streamIndex: number): number {
  const mixedBase = splitMix32(baseSeed | 0);
  const mixedStream = splitMix32((streamIndex + 1) * 0x45d9f3b);
  return splitMix32(mixedBase ^ mixedStream);
}

export class SeededRandom {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
    if (this.state === 0) {
      this.state = 0x6d2b79f5;
    }
  }

  /**
   * Returns a uniform float in [0, 1).
   */
  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /**
   * Returns an integer in [min, max] inclusive.
   */
  nextInt(min: number, max: number): number {
    return Math.floor(this.next() * (max - min + 1)) + min;
  }
}
