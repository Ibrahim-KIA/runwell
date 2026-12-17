'use strict';
const { addDays } = require('./dates');

// A sample beverage plant so judges and new users can try RunWell straight
// away. Everything here is invented. Days are offsets from "today" so the
// sample always looks current.

const SITE = 'Sample: Zaria Springs Beverages';

const ASSETS = [
  ['G-401', 'Standby diesel generator 500 kVA', 'Diesel generator', 'A', 'Utilities', 'Perkins', '2506A-E15TAG2'],
  ['C-301', 'Screw air compressor', 'Air compressor', 'A', 'Utilities', 'Atlas Copco', 'GA 37'],
  ['P-101A', 'RO feed pump A', 'Centrifugal pump', 'A', 'Water treatment', 'Grundfos', 'CR 32-4'],
  ['P-101B', 'RO feed pump B (standby)', 'Centrifugal pump', 'B', 'Water treatment', 'Grundfos', 'CR 32-4'],
  ['F-201', 'Rotary bottle filler', 'Filling machine', 'A', 'Bottling line 1', 'Krones', 'Modulfill'],
  ['K-202', 'Capper', 'Packaging machine', 'B', 'Bottling line 1', 'Krones', 'Capper 24'],
  ['CV-210', 'Bottle conveyor, line 1', 'Conveyor', 'B', 'Bottling line 1', 'Local fabrication', 'Table-top chain'],
  ['M-211', 'Conveyor drive motor', 'Electric motor', 'B', 'Bottling line 1', 'WEG', 'W22 7.5 kW'],
  ['GB-212', 'Conveyor gearbox', 'Gearbox', 'C', 'Bottling line 1', 'SEW', 'R67'],
  ['L-203', 'Labeller', 'Packaging machine', 'B', 'Bottling line 1', 'Krones', 'Canmatic'],
  ['W-204', 'Shrink wrapper', 'Packaging machine', 'C', 'Bottling line 1', 'Smipack', 'BP800'],
  ['B-501', 'Steam boiler 2 t/h', 'Boiler', 'A', 'Utilities', 'Cochran', 'Thermax 2T'],
  ['CH-601', 'Glycol chiller', 'Chiller', 'B', 'Utilities', 'Carrier', '30RB'],
  ['FN-701', 'Cooling tower fan', 'Fan or blower', 'C', 'Utilities', 'Local fabrication', '1.2 m axial'],
];

// [daysAgo, tag, mode, mechanism, downtimeH, repairH, title, description, fix, parts]
const HISTORY = [
  [352, 'G-401', 'FTS', 'CONTAMINATION', 6, 3, 'Generator did not start during grid outage', 'Cranked but would not fire after NEPA outage. Water found in fuel filter bowl.', 'Drained day tank, replaced primary and secondary fuel filters, bled the fuel system.', 'Fuel filter set'],
  [331, 'C-301', 'OHE', 'BLOCKAGE', 4, 2, 'Compressor tripped on high temperature', 'Element outlet temperature alarm at 110 C. Oil cooler fins clogged with dust.', 'Blew out oil cooler with air, cleaned intake filter.', ''],
  [318, 'F-201', 'ELP', 'SEAL', 3, 2.5, 'Filling valve leaking product', 'Valve 14 dripping product between fills, underfilled bottles rejected.', 'Replaced filling valve O-rings and centring bell seal on valve 14.', 'Valve seal kit'],
  [301, 'P-101A', 'VIB', 'MISALIGN', 5, 4, 'RO feed pump vibrating', 'High vibration on pump bearing housing after motor change. Coupling hot.', 'Laser-aligned pump and motor, replaced coupling insert.', 'Coupling insert'],
  [290, 'CV-210', 'UST', 'BREAKAGE', 2, 1.5, 'Conveyor stopped, chain jumped', 'Table-top chain came off sprocket at transfer to labeller.', 'Replaced 3 m of worn chain, adjusted tension.', 'Table-top chain 3 m'],
  [276, 'G-401', 'FTS', 'ELECTRICAL', 3, 1, 'Generator failed to start, weak battery', 'Starter clicked only. Battery at 9.8 V in the morning.', 'Replaced starter battery, fixed battery charger fuse.', 'Battery 12 V 200 Ah'],
  [262, 'B-501', 'LOO', 'CONTAMINATION', 6, 5, 'Boiler steam pressure low', 'Pressure would not climb above 6 bar. Burner nozzle carboned.', 'Cleaned burner nozzle and photocell, adjusted air damper.', 'Burner nozzle'],
  [249, 'C-301', 'OHE', 'LUBRICATION', 5, 3, 'Compressor high temperature again', 'Tripped at 109 C. Oil level low and oil dark.', 'Topped up and then changed compressor oil, changed oil filter.', 'Roto-Inject fluid 20 L, oil filter'],
  [233, 'F-201', 'ELP', 'SEAL', 2, 2, 'Product leak at filler valve', 'Valves 3 and 22 leaking, seals swollen.', 'Replaced seals on valves 3 and 22. Checked CIP chemical concentration.', 'Valve seal kit x2'],
  [221, 'K-202', 'ERO', 'WEAR', 3, 2, 'Loose caps rejected', 'Cap torque inconsistent, many loose caps.', 'Replaced worn capping head clutch pads, set torque.', 'Clutch pads'],
  [210, 'G-401', 'OHE', 'BLOCKAGE', 4, 3, 'Generator high coolant temperature', 'Shut down on high water temperature under load. Radiator core blocked by dust and lint.', 'Cleaned radiator core with water jet, replaced fan belt.', 'Fan belt'],
  [198, 'P-101A', 'ELP', 'SEAL', 2, 3, 'Mechanical seal leaking', 'Water spraying from pump mechanical seal.', 'Replaced mechanical seal.', 'Mechanical seal 32 mm'],
  [187, 'M-211', 'OHE', 'ELECTRICAL', 3, 2, 'Conveyor motor tripping', 'Overload tripping on conveyor drive. One phase current high.', 'Tightened loose terminal on phase L2, replaced burnt lug.', 'Cable lug'],
  [176, 'CH-601', 'LOO', 'CONTAMINATION', 4, 3, 'Chiller low cooling capacity', 'Glycol return temperature high, condenser coils dirty.', 'Washed condenser coils, checked refrigerant pressures.', ''],
  [163, 'C-301', 'OHE', 'BLOCKAGE', 3, 2, 'Compressor overheating, cooler blocked', 'High element temperature. Cooler blocked again, room ventilation poor.', 'Cleaned cooler. Asked civil team to open louvres in compressor room.', ''],
  [151, 'G-401', 'FTS', 'CONTAMINATION', 8, 4, 'Generator would not start, fuel contaminated', 'Engine started then died. Sediment in day tank after new diesel delivery.', 'Drained day tank, changed filters, sent fuel sample to supplier.', 'Fuel filter set'],
  [140, 'F-201', 'ELP', 'SEAL', 3, 2, 'Filler valve leaks', 'Valve 9 leaking. Seals hard and cracked.', 'Replaced seal on valve 9. Changed seal material to EPDM.', 'Valve seal kit'],
  [128, 'L-203', 'SER', 'WEAR', 0, 1, 'Labels slightly skewed', 'Label position drifting on some bottles.', 'Adjusted label guide.', ''],
  [121, 'CV-210', 'NOI', 'LUBRICATION', 1, 1, 'Conveyor squealing', 'Squeal at curve section.', 'Lubricated wear strips, replaced one worn strip.', 'Wear strip'],
  [114, 'B-501', 'FTS', 'CONTROL', 5, 2, 'Boiler did not light', 'Flame failure lockout on start. Photocell dirty.', 'Cleaned photocell and reset burner control.', ''],
  [102, 'C-301', 'OHE', 'BLOCKAGE', 4, 2, 'Compressor high temperature trip', 'Third overheating trip this year. Cooler fins full of dust.', 'Cleaned cooler, fitted temporary extraction fan.', ''],
  [95, 'P-101A', 'VIB', 'WEAR', 6, 5, 'Pump vibration and bearing noise', 'Bearing noise on pump end, vibration 7 mm/s.', 'Replaced pump bearings, checked alignment.', 'Bearing 6308 x2'],
  [88, 'G-401', 'FTS', 'ELECTRICAL', 4, 2, 'Generator failed to start on demand', 'Auto start failed during outage. Start relay contacts burnt.', 'Replaced start relay in control panel.', 'Start relay'],
  [80, 'F-201', 'ELP', 'SEAL', 2, 1.5, 'Filler valve dripping', 'Valve 17 dripping.', 'Replaced seal on valve 17.', 'Valve seal kit'],
  [71, 'GB-212', 'NOI', 'LUBRICATION', 1, 1, 'Gearbox noise', 'Growling from conveyor gearbox.', 'Oil level low; refilled and found small leak at output seal.', 'Gear oil 5 L'],
  [64, 'K-202', 'ERO', 'WEAR', 2, 2, 'Cap torque out of range', 'Loose caps again on heads 2 and 5.', 'Replaced clutch pads on heads 2 and 5.', 'Clutch pads'],
  [57, 'C-301', 'OHE', 'BLOCKAGE', 5, 2, 'Compressor overheating', 'Trip at 111 C. Cooler dusty, room 45 C.', 'Cleaned cooler; extraction fan not running, replaced its capacitor.', 'Fan capacitor'],
  [49, 'W-204', 'SER', 'CONTROL', 0, 1, 'Shrink tunnel temperature alarm', 'Tunnel temperature alarm, film not shrinking well.', 'Recalibrated thermocouple.', ''],
  [43, 'G-401', 'FTS', 'CONTAMINATION', 7, 3, 'Generator would not start, water in fuel', 'Long outage, generator failed to start. Water in fuel again.', 'Drained water, changed filters, fitted water separator on fuel line.', 'Water separator, fuel filter set'],
  [36, 'CH-601', 'HIO', 'CONTROL', 1, 1, 'Chiller short cycling', 'Compressor starting and stopping every few minutes.', 'Reset setpoint differential in controller.', ''],
  [29, 'F-201', 'ELP', 'SEAL', 3, 2, 'Product leak at filler', 'Valves 2 and 11 leaking.', 'Replaced seals on valves 2 and 11.', 'Valve seal kit x2'],
  [22, 'P-101A', 'LOO', 'BLOCKAGE', 2, 1, 'RO feed pressure low', 'Pump discharge pressure low, suction strainer blocked.', 'Cleaned suction strainer.', ''],
  [15, 'M-211', 'OHE', 'ELECTRICAL', 2, 1, 'Conveyor motor hot', 'Motor casing 85 C, cooling fan cover blocked with labels.', 'Cleaned fan cover, checked currents.', ''],
  [9, 'C-301', 'OHE', 'BLOCKAGE', 3, 1.5, 'Compressor tripped on temperature', 'Element temperature 110 C. Cooler blocked again.', 'Cleaned cooler.', ''],
  [4, 'G-401', 'FTS', 'ELECTRICAL', 5, 2, 'Generator auto start failed', 'Generator did not take load during outage; manual start after 4 hours.', 'Cleaned and tightened battery terminals; ATS controller fault code noted.', ''],
];

// [tag, title, intervalDays, lastDoneDaysAgo, leadDays, checklist]
const PLANS = [
  ['G-401', 'Weekly generator test run on load', 7, 9, 1, ['Check fuel, oil and coolant levels', 'Drain water from fuel separator', 'Run on load for 30 minutes', 'Record battery voltage']],
  ['G-401', '250-hour generator service', 90, 70, 7, ['Change engine oil and oil filter', 'Change fuel filters', 'Clean radiator core', 'Check belts and hoses']],
  ['C-301', 'Compressor cooler and filter cleaning', 30, 41, 3, ['Blow out oil cooler', 'Clean or replace intake filter', 'Check oil level', 'Check room ventilation fan']],
  ['C-301', '4000-hour compressor service', 180, 120, 7, ['Change oil and oil filter', 'Change air/oil separator', 'Check drive coupling']],
  ['P-101A', 'Monthly pump condition check', 30, 18, 3, ['Measure vibration at bearings', 'Check seal for leaks', 'Check coupling and alignment', 'Clean suction strainer']],
  ['F-201', 'Filler valve seal inspection', 14, 20, 2, ['Inspect all valve seals', 'Replace hard or swollen seals', 'Check CIP chemical strength']],
  ['K-202', 'Capper head check', 30, 12, 3, ['Measure cap torque on every head', 'Inspect clutch pads']],
  ['CV-210', 'Conveyor chain and wear strip check', 30, 26, 3, ['Measure chain elongation', 'Lubricate wear strips', 'Check sprockets']],
  ['B-501', 'Boiler burner service', 60, 33, 5, ['Clean burner nozzle and photocell', 'Check flame and combustion', 'Test safety valves', 'Blowdown']],
  ['CH-601', 'Chiller condenser wash', 60, 66, 5, ['Wash condenser coils', 'Check refrigerant pressures', 'Check glycol concentration']],
];

// Late completions (in days) used when building PM history, so compliance is
// realistic rather than perfect.
const LATE_PATTERN = [0, 1, 0, 6, 0, 2, 0, 0, 9, 1, 0, 4];

function buildSample(today) {
  const assets = ASSETS.map(([tag, name, equipmentClass, criticality, location, manufacturer, model], i) => ({
    id: `a_${tag.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
    tag,
    name,
    equipmentClass,
    criticality,
    location,
    site: SITE,
    manufacturer,
    model,
    installDate: addDays(today, -(900 + i * 37)),
    sample: true,
  }));
  const idByTag = Object.fromEntries(assets.map((a) => [a.tag, a.id]));
  const byTag = (tag) => idByTag[tag];
  const motor = assets.find((a) => a.tag === 'M-211');
  const box = assets.find((a) => a.tag === 'GB-212');
  motor.parentId = byTag('CV-210');
  box.parentId = byTag('CV-210');

  const events = HISTORY.map(([ago, tag, mode, mech, down, rep, title, description, fix, parts], i) => ({
    id: `e_s${String(i + 1).padStart(3, '0')}`,
    assetId: byTag(tag),
    date: addDays(today, -ago),
    type: 'corrective',
    status: 'closed',
    source: 'sample',
    failureMode: mode,
    mechanism: mech,
    cause: mode === 'SER' ? 'WEAROUT' : null,
    title,
    description,
    fix,
    parts,
    downtimeHours: down,
    repairHours: rep,
  }));

  const plans = PLANS.map(([tag, title, intervalDays, ago, leadDays, checklist], i) => ({
    id: `p_s${String(i + 1).padStart(2, '0')}`,
    assetId: byTag(tag),
    title,
    intervalDays,
    leadDays,
    lastDone: addDays(today, -ago),
    checklist,
    active: true,
    sample: true,
  }));

  const pmOrders = [];
  let k = 0;
  for (const p of plans) {
    // Walk back from the last completion to build a year of history.
    let done = p.lastDone;
    for (let guard = 0; guard < 60; guard++) {
      const late = LATE_PATTERN[k++ % LATE_PATTERN.length];
      const due = addDays(done, -late);
      if (due < addDays(today, -365)) break;
      pmOrders.push({ id: `o_s${pmOrders.length + 1}`, planId: p.id, assetId: p.assetId, dueDate: due, completedDate: done, issueKey: null, source: 'sample' });
      done = addDays(due, -p.intervalDays);
    }
  }
  return { site: SITE, assets, events, plans, pmOrders };
}

module.exports = { buildSample, SITE };
