// ABT #2599 / #2123 regression: a web entry point that sets a Settings value for its own work
// must restore the caller's value when it returns or throws.
// usage (after building libMKF): cp build/libMKF.wasm.js /tmp/x/libMKF.mjs && node tests/scoped-settings.mjs /tmp/x/libMKF.mjs build/libMKF.wasm.wasm
const [,, glue, wasm] = process.argv;
const mod = await import(glue);
const factory = mod.default;
const m = await factory({ locateFile: () => wasm });

const keys = ['coilWindEvenIfNotFit', 'coilIncludeAdditionalCoordinates', 'coilDelimitAndCompact'];
const base = JSON.parse(m.get_settings());
for (const k of keys) base[k] = false;
m.set_settings(JSON.stringify(base));

let failures = 0;
function check(label, out) {
    const s = JSON.parse(m.get_settings());
    const changed = keys.filter(k => s[k] !== false);
    const threw = String(out).startsWith('Exception');
    console.log(`${label}: threw=${threw} changed=${JSON.stringify(changed)}`);
    if (!threw) { console.log('  premise lost: the call was meant to throw after its guard'); failures++; }
    if (changed.length) failures++;
    m.set_settings(JSON.stringify(base));
}

// Throws inside the try, after the guards (a winding that is not an array of windings).
check('wind_layers_and_turns_with_columns',
      m.wind_layers_and_turns_with_columns('{"functionalDescription": 5, "sectionsDescription": []}', ''));
check('calculate_advised_wires_with_context',
      m.calculate_advised_wires_with_context('{}', '{}', '{}', '{}', 25, 1, 5, '{}', false));

console.log(failures ? `FAIL (${failures})` : 'PASS');
process.exit(failures ? 1 : 0);
