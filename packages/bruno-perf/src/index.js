/**
 * Everything reachable from this entry point is browser-safe — no Node built-ins — because
 * bruno-app imports it alongside bruno-electron and bruno-cli. The Node-only half (reading a data
 * file off disk) lives behind the `@usebruno/perf/node` entry point instead.
 */
const { buildStages, buildCustomStages, clampRampUpSeconds } = require('./k6/stages');
const {
  LOAD_MODELS,
  DEFAULT_LOAD_MODEL,
  STAGE_MODES,
  DEFAULT_STAGE_MODE,
  readLoadModel,
  validateLoadProfile,
  buildScenario
} = require('./k6/load-profile');
const { buildK6Script } = require('./k6/script-builder');
const { buildK6FlowScript, allocateVusByWeight, scenarioKeyForFlow, EXTRACT_SOURCES, DEFAULT_EXTRACT_SOURCE } = require('./k6/flow-script-builder');
const { buildTemplateSegments, isStaticSegments, joinStaticSegments } = require('./templateSegments');
const { parseDataFileContent } = require('./dataFile');
const { computeSummary } = require('./summary');
const { buildRunRecord, compareRuns, isComparableTo, NO_REQUESTS_ERROR } = require('./runRecord');
const { targetHostsOf } = require('./targets');
const {
  summarizeFailures,
  createFailureAccumulator,
  recordFailurePoint,
  accumulatedFailures,
  mergeFailureAccumulators
} = require('./failures');
const { createFailureTimeline, recordFailureTimelinePoint, failureTimelineSeries } = require('./failureTimeline');
const { capacityCurvePoints } = require('./capacityCurve');
const { deriveFindings, buildAnalysisReportHtml } = require('./analysisReport');
const {
  createDurationStats,
  recordMetricPoint,
  summaryFromStats,
  mergeDurationStats,
  bucketDistribution
} = require('./durationStats');
const { METRICS_OF_INTEREST, CHARTED_METRICS, isSetupPhaseMetric } = require('./k6/metrics');
const { nameTagFor, endpointLimits } = require('./k6/endpoints');
const { ASSERTION_KINDS, BODY_OPERATORS, DEFAULT_BODY_OPERATOR, KINDS_BY_STEP_KIND, assertionCheckName } = require('./k6/assertions');
const { createCheckStats, recordCheckPoint, mergeCheckStats, checkSummaries } = require('./checkStats');
const { parseSampleLine, redactSecrets, emptyRequestFields } = require('./k6/samples');
const { parseFailureLine, FAILURES_PER_VU } = require('./k6/failureSamples');
const { htmlReportOutputArg } = require('./k6/htmlReport');
const {
  createEndpointStats,
  recordEndpointPoint,
  mergeEndpointStats,
  endpointSummaries
} = require('./endpointStats');
const { phaseBreakdown, phaseMeans, PHASE_SEGMENTS } = require('./phaseStats');

module.exports = {
  buildStages,
  buildCustomStages,
  clampRampUpSeconds,
  LOAD_MODELS,
  DEFAULT_LOAD_MODEL,
  STAGE_MODES,
  DEFAULT_STAGE_MODE,
  readLoadModel,
  validateLoadProfile,
  buildScenario,
  buildK6Script,
  buildK6FlowScript,
  scenarioKeyForFlow,
  allocateVusByWeight,
  EXTRACT_SOURCES,
  DEFAULT_EXTRACT_SOURCE,
  buildTemplateSegments,
  isStaticSegments,
  joinStaticSegments,
  parseDataFileContent,
  computeSummary,
  buildRunRecord,
  compareRuns,
  isComparableTo,
  targetHostsOf,
  NO_REQUESTS_ERROR,
  summarizeFailures,
  createFailureAccumulator,
  recordFailurePoint,
  accumulatedFailures,
  mergeFailureAccumulators,
  createFailureTimeline,
  recordFailureTimelinePoint,
  failureTimelineSeries,
  capacityCurvePoints,
  deriveFindings,
  buildAnalysisReportHtml,
  createDurationStats,
  recordMetricPoint,
  summaryFromStats,
  mergeDurationStats,
  bucketDistribution,
  METRICS_OF_INTEREST,
  CHARTED_METRICS,
  isSetupPhaseMetric,
  phaseBreakdown,
  phaseMeans,
  PHASE_SEGMENTS,
  nameTagFor,
  endpointLimits,
  ASSERTION_KINDS,
  BODY_OPERATORS,
  DEFAULT_BODY_OPERATOR,
  KINDS_BY_STEP_KIND,
  assertionCheckName,
  createCheckStats,
  recordCheckPoint,
  mergeCheckStats,
  checkSummaries,
  parseSampleLine,
  parseFailureLine,
  FAILURES_PER_VU,
  redactSecrets,
  emptyRequestFields,
  htmlReportOutputArg,
  createEndpointStats,
  recordEndpointPoint,
  mergeEndpointStats,
  endpointSummaries
};
