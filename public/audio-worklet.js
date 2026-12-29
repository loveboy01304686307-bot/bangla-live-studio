// AudioWorkletProcessor that downsamples microphone input (48kHz/44.1kHz) to 16kHz signed 16-bit PCM
// and streams low-latency chunks (~64ms / 1024 samples) to the main thread for Gemini Live API.
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.buffer = [];
    this.chunkSize = 1024; // ~64ms at 16kHz
    this.resampleIndex = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || input[0].length === 0) {
      return true;
    }

    const channelData = input[0];
    const ratio = sampleRate / this.targetRate;

    // Linear interpolation resampling to 16kHz
    while (this.resampleIndex < channelData.length) {
      const idx = Math.floor(this.resampleIndex);
      const frac = this.resampleIndex - idx;
      const s0 = channelData[idx];
      const s1 = idx + 1 < channelData.length ? channelData[idx + 1] : s0;
      const sample = s0 + (s1 - s0) * frac;
      const clamped = Math.max(-1, Math.min(1, sample));
      this.buffer.push(clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff);
      this.resampleIndex += ratio;
    }
    this.resampleIndex -= channelData.length;

    while (this.buffer.length >= this.chunkSize) {
      const chunk = new Int16Array(this.chunkSize);
      let sumSq = 0;
      for (let i = 0; i < this.chunkSize; i++) {
        const val = this.buffer[i];
        chunk[i] = val;
        const norm = val / 0x8000;
        sumSq += norm * norm;
      }
      this.buffer.splice(0, this.chunkSize);
      const rms = Math.sqrt(sumSq / this.chunkSize);
      this.port.postMessage({ pcmBuffer: chunk.buffer, rms }, [chunk.buffer]);
    }

    return true;
  }
}

registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
