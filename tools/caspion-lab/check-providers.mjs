// Run on every upgrade. Library changes never silently enable a new source.
import { strict as assert } from 'node:assert';
import { SCRAPERS } from 'israeli-bank-scrapers-core/lib/definitions.js';
import { caspionProviders } from '../../src/domain/caspionProviders.ts';
assert.deepEqual(caspionProviders.map(([id])=>id).sort(),Object.keys(SCRAPERS).sort());
console.log('Caspion registry matches all',caspionProviders.length,'IDs of the installed engine');
