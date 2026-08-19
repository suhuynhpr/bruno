/**
 * Ramp-up/down each take rampUpSeconds, so 2*rampUpSeconds must leave at least 1s for the
 * sustain stage — otherwise a k6 test silently runs longer than the duration configured in the UI.
 */
const clampRampUpSeconds = (rampUpSeconds, durationSeconds) =>
  Math.min(Math.max(0, rampUpSeconds), Math.max(0, Math.floor((durationSeconds - 1) / 2)));

const buildStages = ({ rampUpSeconds, durationSeconds, vus }) => {
  const clampedRampUp = clampRampUpSeconds(rampUpSeconds, durationSeconds);

  if (!clampedRampUp) {
    return [{ duration: `${durationSeconds}s`, target: vus }];
  }

  return [
    { duration: `${clampedRampUp}s`, target: vus },
    { duration: `${durationSeconds - clampedRampUp * 2}s`, target: vus },
    { duration: `${clampedRampUp}s`, target: 0 }
  ];
};

/**
 * A user-drawn stage list, scaled to this scenario's share of the load. Custom stages are what
 * make spike and step profiles expressible at all — the ramp-up/sustain/ramp-down shape
 * `buildStages` derives can only ever describe a single plateau.
 *
 * `share` is 1 for a single-request test and the scenario's fraction of the total for a flow, so
 * every stage target scales together and the profile's shape survives the split.
 */
const buildCustomStages = (customStages, share) =>
  customStages.map((stage) => ({
    duration: `${Math.max(1, Math.round(Number(stage.durationSeconds) || 1))}s`,
    target: Math.max(0, Math.round((Number(stage.target) || 0) * share))
  }));

module.exports = { buildStages, buildCustomStages, clampRampUpSeconds };
