// ABT #2748 probe: call every P9 binding on a real design and summarise the answers.
// usage (after building libMKF): cp build/libMKF.wasm.js /tmp/x/libMKF.mjs && OUT=/tmp/x node tests/p9-bindings.mjs /tmp/x/libMKF.mjs build/libMKF.wasm.wasm <MKF>/tests/testData/Test_Winding_Losses_Abt1463_Transformer.json <MKF>/tests/testData/abt1533_pq65_stacked_sections_real_winding_unfit.json
import fs from 'fs';
const [,, glue, wasm, masPath] = process.argv;
const m = await (await import(glue)).default({ locateFile: () => wasm });
const mas = JSON.parse(fs.readFileSync(masPath, 'utf8'));
const magnetic = JSON.stringify(mas.magnetic);
const op = JSON.stringify(mas.inputs.operatingPoints[0]);
let failures = 0;
const out = process.env.OUT || '/tmp';
function svg(name, s) {
  const bad = typeof s !== 'string' || s.startsWith('Exception') || !s.includes('<svg');
  const tags = {};
  if (!bad) for (const t of ['polygon','path','circle','rect','line','text','animate','desc']) tags[t] = (s.match(new RegExp('<' + t + '\\b', 'g')) || []).length;
  console.log(`${name}: ${bad ? 'FAIL ' + String(s).slice(0, 300) : 'svg ' + s.length + ' B ' + JSON.stringify(tags)}`);
  if (!bad) fs.writeFileSync(`${out}/${name}.svg`, s);
  if (bad) failures++;
  return s;
}
function js(name, s) {
  if (typeof s !== 'string' || s.startsWith('Exception')) { console.log(`${name}: FAIL ${String(s).slice(0, 400)}`); failures++; return null; }
  fs.writeFileSync(`${out}/${name}.json`, s);
  return JSON.parse(s);
}
const t0 = Date.now();
for (const view of ['PEAK', 'ALTERNATING_AMPLITUDE', 'ANIMATION', 'VOLUMETRIC_LOSSES']) {
  const s = svg('plot_core_flux_density_' + view, m.plot_core_flux_density(magnetic, op, view));
  if (view === 'VOLUMETRIC_LOSSES') console.log('  has kW/m3:', s.includes('kW/m3'));
}
const badView = m.plot_core_flux_density(magnetic, op, 'PEEK');
console.log('plot_core_flux_density(PEEK):', String(badView).slice(0, 160));
if (!String(badView).startsWith('Exception')) failures++;

const plot = js('calculate_bh_loop_plot', m.calculate_bh_loop_plot(magnetic, op));
if (plot) {
  console.log('calculate_bh_loop_plot:', JSON.stringify({material: plot.materialName, shape: plot.shapeName, f: plot.frequency, T: plot.temperature, Bsat: plot.saturationFluxDensity, majorPts: plot.majorLoop.magneticFieldStrength.length, frames: plot.frameTimes.length, currentPts: plot.current.length, winding: plot.currentWindingName}));
  for (const l of plot.loops) {
    const B = l.loop.magneticFluxDensity, H = l.loop.magneticFieldStrength;
    console.log(`  loop ${l.source} cell=${l.cellIndex ?? '-'} region=${l.region} pts=${B.length} Bpk=${Math.max(...B.map(Math.abs)).toExponential(3)} T Hpk=${Math.max(...H.map(Math.abs)).toExponential(3)} A/m Pv=${l.loop.totalVolumetricLosses.toExponential(3)} W/m3 (hyst ${l.loop.hysteresisVolumetricLosses.toExponential(3)}, eddy ${l.loop.eddyCurrentVolumetricLosses.toExponential(3)}, excess ${l.loop.excessVolumetricLosses.toExponential(3)})`);
    if (!(l.loop.totalVolumetricLosses > 0) || B.length < 3) failures++;
  }
}
svg('plot_bh_loop', m.plot_bh_loop(magnetic, op));
svg('plot_bh_loop_animation', m.plot_bh_loop_animation(magnetic, op));
svg('plot_bh_waveform_animation', m.plot_bh_waveform_animation(magnetic, op));

const fit = js('calculate_fit_problems', m.calculate_fit_problems(magnetic));
if (fit) console.log('calculate_fit_problems:', JSON.stringify({windingFits: fit.windingFits, copperOverlaps: fit.copperOverlaps.length, kinds: [...new Set(fit.copperOverlaps.map(o => o.kind))], turnsOutsideWindow: fit.turnsOutsideWindow.length, first: fit.copperOverlaps[0] && {kind: fit.copperOverlaps[0].kind, first: fit.copperOverlaps[0].first, second: fit.copperOverlaps[0].second, overlap: fit.copperOverlaps[0].overlap}}));
if (process.argv[5]) {
  const bad = JSON.parse(fs.readFileSync(process.argv[5], 'utf8'));
  const badMag = JSON.stringify(bad.magnetic || bad);
  const sBase = JSON.parse(m.get_settings());
  m.set_settings(JSON.stringify({...sBase, coilUseRealWindingGeometry: true}));
  const f2 = js('calculate_fit_problems_unfit', m.calculate_fit_problems(badMag));
  if (f2) console.log('calculate_fit_problems(unfit design):', JSON.stringify({windingFits: f2.windingFits, copperOverlaps: f2.copperOverlaps.length, kinds: [...new Set(f2.copperOverlaps.map(o => o.kind))], turnsOutsideWindow: f2.turnsOutsideWindow.length, sides: [...new Set(f2.turnsOutsideWindow.map(o => o.side))], maxOverrun: Math.max(0, ...f2.turnsOutsideWindow.map(o => o.overrun))}));
  const pt = svg('plot_turns_unfit', m.plot_turns(badMag));
  console.log('  plot_turns_unfit has fit-failure desc:', pt.includes('om-winding-fit-failure'), ' red overlap/outside classes:', (pt.match(/copper_overlap|copper_outside_window/g) || []).length);
  m.set_settings(JSON.stringify(sBase));
}

const rep = js('calculate_manufacturability_report', m.calculate_manufacturability_report(JSON.stringify({inputs: mas.inputs, magnetic: mas.magnetic, outputs: mas.outputs || []})));
if (rep) {
  console.log('calculate_manufacturability_report:', JSON.stringify({n: rep.findings.length, pass: rep.numberPass, warn: rep.numberWarnings, fail: rep.numberFails, notEval: rep.numberNotEvaluated, notApp: rep.numberNotApplicable, info: rep.numberInformational}));
  for (const f of rep.findings) console.log(`  ${f.ruleId} ${f.status}${f.scope ? ' scope=' + f.scope : ''}${f.measuredValue !== undefined ? ' measured=' + f.measuredValue + (f.unit ? ' ' + f.unit : '') : ''}  ${String(f.message || f.reason).slice(0, 110)}`);
  if (rep.findings.length !== 22) failures++;
}

svg('plot_thermal_circuit', m.plot_thermal_circuit(magnetic, op));
const th = js('calculate_thermal_circuit', m.calculate_thermal_circuit(magnetic, op));
if (th) {
  const parts = {}; for (const n of th.nodes) parts[n.part] = (parts[n.part] || 0) + 1;
  const types = {}; for (const r of th.resistances) types[r.type] = (types[r.type] || 0) + 1;
  const P = th.nodes.reduce((a, n) => a + n.powerDissipation, 0);
  console.log('calculate_thermal_circuit:', JSON.stringify({converged: th.converged, iterations: th.iterationsToConverge, Tmax: th.maximumTemperature, Rth: th.totalThermalResistance, nodes: th.nodes.length, parts, resistances: th.resistances.length, types, totalPower: P, minR: Math.min(...th.resistances.map(r => r.resistance)), maxR: Math.max(...th.resistances.map(r => r.resistance))}));
}

const sets = js('get_winding_losses_model_sets', m.get_winding_losses_model_sets(magnetic));
if (sets) console.log('get_winding_losses_model_sets:', JSON.stringify({default: sets.default, applicable: sets.applicable, sets: sets.sets.map(s => s.id)}));

const s0 = JSON.parse(m.get_settings());
console.log('get_settings: windingLossesModelSet=%s circuitSimulatorIncludeSaturation=%s', s0.windingLossesModelSet, s0.circuitSimulatorIncludeSaturation);
const s1 = {...s0, windingLossesModelSet: 'DOWELL_1D', circuitSimulatorIncludeSaturation: true};
m.set_settings(JSON.stringify(s1));
const s2 = JSON.parse(m.get_settings());
console.log('after set_settings: windingLossesModelSet=%s circuitSimulatorIncludeSaturation=%s', s2.windingLossesModelSet, s2.circuitSimulatorIncludeSaturation);
if (s2.windingLossesModelSet !== 'DOWELL_1D' || s2.circuitSimulatorIncludeSaturation !== true) failures++;
try { m.set_settings(JSON.stringify({...s0, windingLossesModelSet: 'NOPE'})); console.log('set_settings(NOPE): did not throw'); failures++; }
catch (e) { console.log('set_settings(NOPE): threw', typeof e === 'number' ? '(pointer ' + e + ')' : String(e).slice(0, 120)); }
m.set_settings(JSON.stringify(s0));
const s3 = JSON.parse(m.get_settings());
console.log('restored: windingLossesModelSet=%s circuitSimulatorIncludeSaturation=%s', s3.windingLossesModelSet, s3.circuitSimulatorIncludeSaturation);
console.log(`total ${(Date.now() - t0) / 1000}s; ${failures ? 'FAIL (' + failures + ')' : 'PASS'}`);
process.exit(failures ? 1 : 0);
