// Unit checks for page widths + surface alpha — run: gjs -m devtools/test-panel.js
// (where panels go moved to lib/drawers.js, checked by test-drawers.js)
import {surfaceAlpha, pageWidthFor, hexToRgba, PANEL_WIDTH} from '../extensions/pastel-drop@pastel-os/lib/geometry.js';

let failures = 0;
function check(name, cond) {
    if (!cond) {
        failures++;
        print(`FAIL ${name}`);
    } else print(`ok   ${name}`);
}

// Tab widths as Caelestia's come out: 275 + 340 + 200 with two 12px gaps for the dashboard, 1000 for media.
check('default width', PANEL_WIDTH === 760 && pageWidthFor('calendar') === 760);
check('dashboard width', pageWidthFor('dashboard') === 275 + 340 + 200 + 12 * 2);
check('media width', pageWidthFor('media') === 1000);
check('hex to floats', hexToRgba('#ff0000', 0.5).join() === '1,0,0,0.5' && hexToRgba('#fff').join() === '1,1,1,1');

// Without Blur my Shell the surface must not be see-through.
check('solid fallback is fully opaque', surfaceAlpha('solid') === 1);
check('tint fallback is near-opaque', surfaceAlpha('tint') === 0.95);
check('unknown fallback defaults opaque', surfaceAlpha('bogus') === 1);

print(failures ? `${failures} FAILURES` : 'ALL OK');
if (failures) throw new Error('test-panel failed');
