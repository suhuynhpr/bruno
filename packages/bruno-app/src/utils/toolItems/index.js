// "Tool items" are Bruno-specific dev-tool configs (not requests) that live as their own sidebar
// item, each backed by a plain JSON file on disk — see bruno-electron's utils/filesystem.js
// getToolItemSuffix/getToolItemType, which this mirrors so filenames match on both sides.

export const TOOL_ITEM_SUFFIXES = {
  'perf-test-flow': '.perf-flow.json',
  'webrtc-call-test': '.webrtc-call.json'
};

export const TOOL_ITEM_LABELS = {
  'perf-test-flow': 'Perf Test Flow',
  'webrtc-call-test': 'WebRTC Call Test'
};

// A tool item keeps its whole configuration in the file body instead of a `request`, so these keys
// *are* its content. File events copy an explicit field list onto the item, so a key missing from
// here is silently dropped and the editor opens showing defaults over a file that has real content.
const TOOL_ITEM_CONTENT_KEYS = ['flows', 'setup', 'config', 'callScript'];

/** Copies a tool item's content onto an item (a Redux draft), leaving other item types untouched. */
export const assignToolItemContent = (item, data) => {
  TOOL_ITEM_CONTENT_KEYS.forEach((key) => {
    if (data[key] !== undefined) {
      item[key] = data[key];
    }
  });
};

export const getDefaultToolItemContent = (itemType) => {
  if (itemType === 'perf-test-flow') {
    return {
      config: { vus: 10, durationSeconds: 30, rampUpSeconds: 5 },
      flows: []
    };
  }

  if (itemType === 'webrtc-call-test') {
    return {
      config: { targetConcurrency: 10, rampUpSeconds: 5, callTimeoutMs: 30000, audioDurationSeconds: 5 },
      callScript: {
        mode: 'inline',
        code: `module.exports = async function placeCall(page, { callId, vars }) {
  await page.goto('https://your-voice-app.example.com/call?target=100');
  await page.waitForSelector('.call-status[data-state="connected"]', { timeout: 15000 });
  const connectedAtMs = Date.now();
  await page.waitForTimeout(5000);
  return { connected: true, connectedAtMs, error: null };
};
`,
        filePath: ''
      }
    };
  }

  throw new Error(`Unknown tool item type: ${itemType}`);
};
