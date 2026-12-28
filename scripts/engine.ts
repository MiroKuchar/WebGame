/** Loads the engine for the scripts: import this first. */
import { readFileSync } from 'node:fs';
import { startEngine } from '../src/engine/core';

await startEngine(readFileSync(new URL('../src/engine/engine.wasm', import.meta.url)));
