const { buildStages, buildCustomStages } = require('./stages');

/**
 * How the load is held steady.
 *
 * `vus` holds a number of concurrent virtual users — it answers "what happens with N users
 * online?" but the throughput it produces drifts with the target's own latency, so it can't
 * answer "can this take 500 requests/second?".
 *
 * `arrival-rate` holds a request rate instead, allocating however many VUs that takes. It is the
 * model to use for capacity work, because the load stays fixed while the target slows down.
 */
const LOAD_MODELS = ['vus', 'arrival-rate'];
const DEFAULT_LOAD_MODEL = 'vus';

const STAGE_MODES = ['auto', 'custom'];
const DEFAULT_STAGE_MODE = 'auto';

// An arrival-rate scenario needs VUs allocated up front to issue its requests. One VU can sustain
// roughly one request/second when responses take ~1s, so the target rate is the baseline; the
// ceiling allows for responses up to 4x slower before k6 starts dropping iterations.
const PREALLOCATED_VUS_PER_RPS = 1;
const MAX_VUS_HEADROOM = 4;

const readLoadModel = (config) => (LOAD_MODELS.includes(config?.loadModel) ? config.loadModel : DEFAULT_LOAD_MODEL);
const readStageMode = (config) => (STAGE_MODES.includes(config?.stageMode) ? config.stageMode : DEFAULT_STAGE_MODE);

const validateLoadProfile = (config) => {
  if (config?.loadModel && !LOAD_MODELS.includes(config.loadModel)) {
    throw new Error(`Unknown load model "${config.loadModel}". Supported: ${LOAD_MODELS.join(', ')}.`);
  }
  if (config?.stageMode && !STAGE_MODES.includes(config.stageMode)) {
    throw new Error(`Unknown stage mode "${config.stageMode}". Supported: ${STAGE_MODES.join(', ')}.`);
  }
  if (readStageMode(config) === 'custom' && !(config?.customStages || []).length) {
    throw new Error('Custom stages are selected but none are defined — add at least one stage, or switch back to auto.');
  }
};

/**
 * Builds one k6 scenario for a share of the total load. `share` is 1 for a single-request test
 * and the scenario's fraction of the total for one flow of a multi-flow test, so both the derived
 * and the user-drawn stage shapes split the same way.
 */
const buildScenario = ({ config, exec, share = 1 }) => {
  const loadModel = readLoadModel(config);
  const stageMode = readStageMode(config);
  const durationSeconds = Math.max(1, Number(config?.durationSeconds) || 30);
  const rampUpSeconds = Math.max(0, Number(config?.rampUpSeconds) || 0);

  const peak
    = loadModel === 'arrival-rate'
      ? Math.max(1, Number(config?.targetRate) || 1)
      : Math.max(1, Number(config?.vus) || 1);

  const stages
    = stageMode === 'custom'
      ? buildCustomStages(config.customStages, share)
      : buildStages({ rampUpSeconds, durationSeconds, vus: Math.max(1, Math.round(peak * share)) });

  if (loadModel === 'vus') {
    return { executor: 'ramping-vus', exec, startVUs: 0, stages };
  }

  const peakRate = Math.max(...stages.map((stage) => stage.target), 1);
  const preAllocatedVUs = Math.max(1, Math.ceil(peakRate * PREALLOCATED_VUS_PER_RPS));

  return {
    executor: 'ramping-arrival-rate',
    exec,
    startRate: 0,
    timeUnit: '1s',
    preAllocatedVUs,
    maxVUs: preAllocatedVUs * MAX_VUS_HEADROOM,
    stages
  };
};

module.exports = {
  LOAD_MODELS,
  DEFAULT_LOAD_MODEL,
  STAGE_MODES,
  DEFAULT_STAGE_MODE,
  readLoadModel,
  validateLoadProfile,
  buildScenario
};
