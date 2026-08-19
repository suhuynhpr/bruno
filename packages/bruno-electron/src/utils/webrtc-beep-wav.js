const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DEFAULT_OPTIONS = { durationSeconds: 5, frequencyHz: 1000, sampleRate: 16000 };

/**
 * Synthesizes a mono 16-bit PCM WAV sine-wave tone entirely in JS (no ffmpeg dependency) — used
 * as the fake microphone input for WebRTC load test calls via Chromium's
 * `--use-file-for-fake-audio-capture` flag.
 */
const synthesizeBeepWav = (options = {}) => {
  const { durationSeconds, frequencyHz, sampleRate } = { ...DEFAULT_OPTIONS, ...options };
  const numSamples = Math.round(durationSeconds * sampleRate);
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buffer.writeUInt16LE(2, 32); // block align
  buffer.writeUInt16LE(16, 34); // bits per sample
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const sample = Math.sin((2 * Math.PI * frequencyHz * i) / sampleRate) * 0.8 * 32767;
    buffer.writeInt16LE(Math.round(sample), 44 + i * 2);
  }

  return buffer;
};

/**
 * Returns a cached WAV file path for the given tone parameters, synthesizing and writing it only
 * the first time a parameter combination is requested.
 */
const getCachedBeepWavPath = (options, cacheDir) => {
  const params = { ...DEFAULT_OPTIONS, ...options };
  const hash = crypto.createHash('sha1').update(JSON.stringify(params)).digest('hex').slice(0, 16);
  const wavPath = path.join(cacheDir, `beep-${hash}.wav`);

  if (!fs.existsSync(wavPath)) {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(wavPath, synthesizeBeepWav(params));
  }

  return wavPath;
};

module.exports = { synthesizeBeepWav, getCachedBeepWavPath };
