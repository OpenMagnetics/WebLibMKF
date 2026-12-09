// ABT #2899: the web's forced layer counts. wind / wind_with_columns take `_numberLayers` ({section name:
// layers}) and wind those sections in exactly that many layers; MKF refuses a count the window cannot hold
// with COIL_FORCED_LAYERS_DO_NOT_FIT. wind_layers_and_turns_with_columns takes the studio's drawn rectangles
// as `_customSectionRects` and refuses a forced section grown over another with
// COIL_FORCED_LAYERS_OVERLAP_SECTION.
// usage (after building libMKF): cp build/libMKF.wasm.js /tmp/x/libMKF.mjs &&
//   node tests/forced-number-layers.mjs /tmp/x/libMKF.mjs build/libMKF.wasm.wasm <WebFrontend>/tests/fixtures/efd20_95_flyback_saturates.json
import fs from 'node:fs';

const [,, glue, wasm, fixturePath] = process.argv;
const factory = (await import(glue)).default;
const m = await factory({ locateFile: () => wasm });
// The web loads the embedded databases before any wind (WebFrontend src/main.js); without them every wind is refused.
m.load_core_materials('');
m.load_core_shapes('');
m.load_wires('');

const mas = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const baseCoil = mas.magnetic.coil;
const windings = baseCoil.functionalDescription.length;
const pattern = JSON.stringify([...Array(windings).keys()]);
const margins = JSON.stringify(Array(windings).fill([0, 0]));
const columns = JSON.stringify(mas.magnetic.core.processedDescription.columns);

let failures = 0;
function check(label, ok, detail = '') {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ': ' + detail : ''}`);
    if (!ok) failures++;
}
// The builder always sends each section's turns alignment and layer orientation (BasicCoilSelector wind());
// the wind reads them unconditionally. Taken from the fixture's stored layers.
const turnsAlignment = {}, layersOrientation = {};
for (const layer of baseCoil.layersDescription.filter((l) => l.type === 'conduction')) {
    turnsAlignment[layer.section] = layer.turnsAlignment;
    layersOrientation[layer.section] = layer.orientation;
}
function wind(extra) {
    const coil = { functionalDescription: baseCoil.functionalDescription, bobbin: baseCoil.bobbin,
                   _turnsAlignment: turnsAlignment, _layersOrientation: layersOrientation, ...extra };
    return m.wind_with_columns(JSON.stringify(coil), columns, 1, '[]', pattern, margins, '', true);
}
function layersOf(coil, sectionName) {
    return coil.layersDescription.filter((l) => l.type === 'conduction' && l.section === sectionName).length;
}
function sectionOf(coil, sectionName) {
    return coil.sectionsDescription.find((s) => s.name === sectionName);
}
function codeOf(reply) {
    const match = /^Exception: \[([A-Z_0-9]+)\]/.exec(reply);
    return match ? match[1] : null;
}

const SECONDARY = 'Secondary 1 section 0';
const free = JSON.parse(wind({}));
check('unforced: the wind chooses one layer for Secondary 1 and states no count',
      layersOf(free, SECONDARY) === 1 && sectionOf(free, SECONDARY).numberLayers == null,
      `layers ${layersOf(free, SECONDARY)}, numberLayers ${sectionOf(free, SECONDARY).numberLayers}`);

const forcedReply = wind({ _numberLayers: { [SECONDARY]: 2 } });
const forced = forcedReply.startsWith('Exception') ? null : JSON.parse(forcedReply);
check('forced to 2: Secondary 1 is wound in 2 layers and the section states 2',
      forced != null && layersOf(forced, SECONDARY) === 2 && sectionOf(forced, SECONDARY).numberLayers === 2,
      forced == null ? forcedReply.slice(0, 200) : `layers ${layersOf(forced, SECONDARY)}, numberLayers ${sectionOf(forced, SECONDARY).numberLayers}`);
check('forced to 2: every turn is still wound', forced != null && forced.turnsDescription.length === free.turnsDescription.length);

const refused = wind({ _numberLayers: { 'Primary section 0': 200 } });
check('200 layers on the Primary: refused with COIL_FORCED_LAYERS_DO_NOT_FIT', codeOf(refused) === 'COIL_FORCED_LAYERS_DO_NOT_FIT', refused.slice(0, 160));

check('0 layers: refused', wind({ _numberLayers: { [SECONDARY]: 0 } }).startsWith('Exception'));
check('a count given as text: refused', wind({ _numberLayers: { [SECONDARY]: '2' } }).startsWith('Exception'));
check('_numberLayers not an object: refused', wind({ _numberLayers: [2] }).startsWith('Exception'));

// The studio's re-flow of drawn rectangles. Secondary 0 (between the Primary and Secondary 1) forced to more
// layers than its drawn rectangle holds grows over a neighbour: refused, but only when the drawn rectangles
// ride the call (MKF's apply_custom_section_rects); the plain re-flow does not check.
const MIDDLE = 'Secondary 0 section 0';
const drawn = JSON.parse(JSON.stringify(free));
const middle = sectionOf(drawn, MIDDLE);
middle.numberLayers = 6;
const rects = { [MIDDLE]: { coordinates: middle.coordinates, dimensions: middle.dimensions } };
const reflow = (extra) => m.wind_layers_and_turns_with_columns(JSON.stringify({ ...drawn, ...extra }), columns);
const overlap = reflow({ _customSectionRects: rects, _numberLayers: { [MIDDLE]: 6 } });
check('drawn Secondary 0 forced to 6 layers: refused with COIL_FORCED_LAYERS_OVERLAP_SECTION',
      codeOf(overlap) === 'COIL_FORCED_LAYERS_OVERLAP_SECTION', overlap.slice(0, 200));
const plain = reflow({});
check('the same coil without the drawn rectangles is re-flowed as before (no overlap check)',
      codeOf(plain) !== 'COIL_FORCED_LAYERS_OVERLAP_SECTION', plain.slice(0, 120));
const unforcedDrawn = JSON.parse(JSON.stringify(free));
const fits = m.wind_layers_and_turns_with_columns(JSON.stringify({ ...unforcedDrawn, _customSectionRects: { [MIDDLE]: rects[MIDDLE] } }), columns);
check('a drawn rectangle with no forced count re-flows', !fits.startsWith('Exception'), fits.slice(0, 160));

console.log(failures ? `FAIL (${failures})` : 'PASS');
process.exit(failures ? 1 : 0);
