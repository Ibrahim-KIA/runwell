'use strict';
// Reference lists based on ISO 14224 (reliability and maintenance data for
// petroleum, petrochemical and natural gas industries). Codes and wording are
// simplified for day-to-day use by plant maintenance teams.

const FAILURE_MODES = [
  { code: 'AIR', name: 'Abnormal instrument reading' },
  { code: 'BRD', name: 'Breakdown' },
  { code: 'ELP', name: 'External leakage (process medium)' },
  { code: 'ELU', name: 'External leakage (utility medium)' },
  { code: 'ERO', name: 'Erratic output' },
  { code: 'FTS', name: 'Fail to start on demand' },
  { code: 'STP', name: 'Fail to stop on demand' },
  { code: 'HIO', name: 'High output' },
  { code: 'LOO', name: 'Low output' },
  { code: 'INL', name: 'Internal leakage' },
  { code: 'NOI', name: 'Noise' },
  { code: 'OHE', name: 'Overheating' },
  { code: 'PLU', name: 'Plugged or choked' },
  { code: 'SER', name: 'Minor in-service problem' },
  { code: 'STD', name: 'Structural deficiency' },
  { code: 'UST', name: 'Spurious stop' },
  { code: 'VIB', name: 'Vibration' },
  { code: 'OTH', name: 'Other' },
];

const MECHANISMS = [
  { code: 'WEAR', name: 'Wear' },
  { code: 'FATIGUE', name: 'Fatigue' },
  { code: 'CORROSION', name: 'Corrosion' },
  { code: 'EROSION', name: 'Erosion' },
  { code: 'LOOSENESS', name: 'Looseness' },
  { code: 'MISALIGN', name: 'Misalignment or imbalance' },
  { code: 'LUBRICATION', name: 'Lubrication failure' },
  { code: 'CONTAMINATION', name: 'Contamination' },
  { code: 'OVERHEAT', name: 'Overheating (thermal)' },
  { code: 'ELECTRICAL', name: 'Electrical fault' },
  { code: 'CONTROL', name: 'Control or instrument failure' },
  { code: 'BLOCKAGE', name: 'Blockage' },
  { code: 'SEAL', name: 'Seal or gasket failure' },
  { code: 'BREAKAGE', name: 'Breakage' },
  { code: 'EXTERNAL', name: 'External influence (power, supply, weather)' },
  { code: 'UNKNOWN', name: 'Unknown' },
];

const CAUSES = [
  { code: 'DESIGN', name: 'Design related' },
  { code: 'INSTALL', name: 'Fabrication or installation' },
  { code: 'OPERATION', name: 'Operation or maintenance error' },
  { code: 'WEAROUT', name: 'Expected wear and tear' },
  { code: 'MANAGEMENT', name: 'Management or documentation' },
  { code: 'MISC', name: 'Miscellaneous or unknown' },
];

const EQUIPMENT_CLASSES = [
  'Centrifugal pump',
  'Reciprocating pump',
  'Air compressor',
  'Electric motor',
  'Diesel generator',
  'Boiler',
  'Heat exchanger',
  'Chiller',
  'Conveyor',
  'Gearbox',
  'Filling machine',
  'Packaging machine',
  'Fan or blower',
  'Valve',
  'Other',
];

const CRITICALITY = {
  A: { label: 'A (stops production or unsafe)', weight: 3 },
  B: { label: 'B (reduces output)', weight: 2 },
  C: { label: 'C (little effect)', weight: 1 },
};

const byCode = (list) => Object.fromEntries(list.map((x) => [x.code, x]));
const MODE_BY_CODE = byCode(FAILURE_MODES);
const MECH_BY_CODE = byCode(MECHANISMS);
const CAUSE_BY_CODE = byCode(CAUSES);

function modeName(code) {
  return (MODE_BY_CODE[code] && MODE_BY_CODE[code].name) || code || 'Unknown';
}
function mechanismName(code) {
  return (MECH_BY_CODE[code] && MECH_BY_CODE[code].name) || code || 'Unknown';
}
function causeName(code) {
  return (CAUSE_BY_CODE[code] && CAUSE_BY_CODE[code].name) || code || 'Unknown';
}

// Accepts a code or a free-text name ("vibration", "Fail to start") and returns a code.
function normaliseMode(value) {
  if (!value) return null;
  const v = String(value).trim();
  const upper = v.toUpperCase();
  if (MODE_BY_CODE[upper]) return upper;
  const lower = v.toLowerCase();
  const hit = FAILURE_MODES.find(
    (m) => m.name.toLowerCase() === lower || m.name.toLowerCase().startsWith(lower)
  );
  return hit ? hit.code : null;
}
function normaliseMechanism(value) {
  if (!value) return null;
  const v = String(value).trim();
  const upper = v.toUpperCase();
  if (MECH_BY_CODE[upper]) return upper;
  const lower = v.toLowerCase();
  const hit = MECHANISMS.find(
    (m) => m.name.toLowerCase() === lower || m.name.toLowerCase().startsWith(lower)
  );
  return hit ? hit.code : null;
}

module.exports = {
  FAILURE_MODES,
  MECHANISMS,
  CAUSES,
  EQUIPMENT_CLASSES,
  CRITICALITY,
  modeName,
  mechanismName,
  causeName,
  normaliseMode,
  normaliseMechanism,
};
