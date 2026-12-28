/** Loads the engine for the tests, which change states by hand: it reads them anew for every question. */
import { readFileSync } from 'node:fs';
import { readAnew, startEngine } from '../src/engine/core';

await startEngine(readFileSync(new URL('../src/engine/engine.wasm', import.meta.url)));
readAnew(true);
