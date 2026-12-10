/**
 * Prints the size of each circuit: rows, public input size and a breakdown by
 * gate type. Needs no compilation and finishes in a few seconds.
 *
 *   npm run analyze
 */
import { ExitProgram, TransferProgram } from '../src/index.js';

// o1js circuit analysis is not re-entrant, so the programs run one at a time.
const programs = [
  [
    'transfer',
    TransferProgram.publicInputType,
    () => TransferProgram.analyzeSingleMethod('transfer'),
  ],
  ['exit', ExitProgram.publicInputType, () => ExitProgram.analyzeSingleMethod('exit')],
] as const;

for (const [name, publicInput, analyze] of programs) {
  const analysis = await analyze();
  const gates = Object.entries(analysis.summary())
    .filter(([gate]) => gate !== 'Total rows')
    .sort(([, a], [, b]) => b - a);

  console.log(`\n${name}`);
  console.log(`  rows               ${analysis.rows}`);
  console.log(`  public input       ${publicInput.sizeInFields()} field elements`);
  for (const [gate, count] of gates) console.log(`  ${gate.padEnd(18)} ${count}`);
}
