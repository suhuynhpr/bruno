const fs = require('fs');
const os = require('os');
const path = require('path');
const { synthesizeBeepWav, getCachedBeepWavPath } = require('./webrtc-beep-wav');

describe('synthesizeBeepWav', () => {
  it('writes a valid RIFF/WAVE header', () => {
    const buffer = synthesizeBeepWav({ durationSeconds: 1, sampleRate: 8000 });

    expect(buffer.toString('ascii', 0, 4)).toBe('RIFF');
    expect(buffer.toString('ascii', 8, 12)).toBe('WAVE');
    expect(buffer.toString('ascii', 12, 16)).toBe('fmt ');
    expect(buffer.toString('ascii', 36, 40)).toBe('data');
    expect(buffer.readUInt16LE(20)).toBe(1); // PCM
    expect(buffer.readUInt16LE(22)).toBe(1); // mono
    expect(buffer.readUInt16LE(34)).toBe(16); // bits per sample
  });

  it('produces a buffer sized for the requested duration and sample rate', () => {
    const buffer = synthesizeBeepWav({ durationSeconds: 2, sampleRate: 8000 });
    const expectedDataSize = 2 * 8000 * 2; // duration * sampleRate * 2 bytes/sample
    expect(buffer.length).toBe(44 + expectedDataSize);
    expect(buffer.readUInt32LE(40)).toBe(expectedDataSize);
  });

  it('produces a non-silent signal', () => {
    const buffer = synthesizeBeepWav({ durationSeconds: 1, sampleRate: 8000 });
    let hasNonZeroSample = false;
    for (let offset = 44; offset < buffer.length; offset += 2) {
      if (buffer.readInt16LE(offset) !== 0) {
        hasNonZeroSample = true;
        break;
      }
    }
    expect(hasNonZeroSample).toBe(true);
  });

  it('applies default parameters when none are given', () => {
    const buffer = synthesizeBeepWav();
    expect(buffer.length).toBe(44 + 5 * 16000 * 2);
  });
});

describe('getCachedBeepWavPath', () => {
  let cacheDir;

  beforeEach(() => {
    cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-webrtc-beep-test-'));
  });

  afterEach(() => {
    fs.rmSync(cacheDir, { recursive: true, force: true });
  });

  it('writes the WAV file on first request', () => {
    const wavPath = getCachedBeepWavPath({}, cacheDir);
    expect(fs.existsSync(wavPath)).toBe(true);
  });

  it('reuses the cached file on a second request with the same parameters', () => {
    const firstPath = getCachedBeepWavPath({ frequencyHz: 800 }, cacheDir);
    const firstMtime = fs.statSync(firstPath).mtimeMs;

    const secondPath = getCachedBeepWavPath({ frequencyHz: 800 }, cacheDir);
    const secondMtime = fs.statSync(secondPath).mtimeMs;

    expect(secondPath).toBe(firstPath);
    expect(secondMtime).toBe(firstMtime);
  });

  it('generates a different cached file for different tone parameters', () => {
    const path800 = getCachedBeepWavPath({ frequencyHz: 800 }, cacheDir);
    const path1000 = getCachedBeepWavPath({ frequencyHz: 1000 }, cacheDir);
    expect(path800).not.toBe(path1000);
  });
});
