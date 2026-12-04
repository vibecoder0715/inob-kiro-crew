/** Small LRU cache of encoded audio buffers (returns defensive copies since decodeAudioData detaches buffers). */
export class ClipCache {
  private map = new Map<string, ArrayBuffer>();
  constructor(private max = 80) {}

  get(key: string): ArrayBuffer | undefined {
    const v = this.map.get(key);
    if (!v) return undefined;
    this.map.delete(key);
    this.map.set(key, v);
    return v.slice(0);
  }

  set(key: string, v: ArrayBuffer): void {
    this.map.delete(key);
    this.map.set(key, v.slice(0));
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  get size(): number {
    return this.map.size;
  }
}
