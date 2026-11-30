// myTube 升降 Key：不改變速度、只改變音高（兩個讀取頭交錯淡入淡出的延遲線變調法）
class PitchShift extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'ratio', defaultValue: 1, minValue: 0.5, maxValue: 2 }]; }
  constructor() {
    super();
    this.size = 16384; this.mask = this.size - 1;
    this.buf = [new Float32Array(this.size), new Float32Array(this.size)];
    this.w = 0;
    this.grain = Math.round(sampleRate * 0.06);       // 每一小段約 60 毫秒
    this.d = 0;                                       // 讀取頭跟寫入頭的距離（0～grain）
  }
  read(ch, pos) {
    const b = this.buf[ch], i = Math.floor(pos), f = pos - i;
    const a = b[i & this.mask], c = b[(i + 1) & this.mask];
    return a + (c - a) * f;
  }
  process(inputs, outputs, params) {
    const inp = inputs[0], out = outputs[0];
    if (!inp || !inp.length) return true;
    const n = out[0].length, r = params.ratio.length ? params.ratio[0] : 1;
    const chs = Math.min(out.length, 2);
    if (Math.abs(r - 1) < 1e-4) {                      // 原調：直接通過（不加延遲、不會有雜音）
      for (let c = 0; c < out.length; c++) out[c].set(inp[Math.min(c, inp.length - 1)]);
      for (let i = 0; i < n; i++) { for (let c = 0; c < chs; c++) this.buf[c][this.w] = inp[Math.min(c, inp.length - 1)][i]; this.w = (this.w + 1) & this.mask; }
      return true;
    }
    const G = this.grain, step = 1 - r;
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < chs; c++) this.buf[c][this.w] = inp[Math.min(c, inp.length - 1)][i];
      this.d += step; if (this.d < 0) this.d += G; else if (this.d >= G) this.d -= G;
      const d1 = this.d, d2 = (this.d + G / 2) % G;
      const p1 = d1 / G, p2 = d2 / G;
      const g1 = Math.sin(Math.PI * p1) ** 2, g2 = Math.sin(Math.PI * p2) ** 2;   // 兩個加起來永遠 = 1
      for (let c = 0; c < chs; c++) {
        out[c][i] = this.read(c, this.w - 2 - d1) * g1 + this.read(c, this.w - 2 - d2) * g2;
      }
      this.w = (this.w + 1) & this.mask;
    }
    for (let c = chs; c < out.length; c++) out[c].set(out[0]);
    return true;
  }
}
registerProcessor('mt-pitch-shift', PitchShift);
