/**
 * End-to-end walkthrough: two private transfers in one epoch, a checkpoint,
 * and an exit to the main chain, each proven and verified for real.
 *
 *   npm run demo
 *
 * The first run compiles both circuits; later runs reuse the cached keys.
 */
import { Field, PrivateKey, UInt64, verify } from 'o1js';
import { compile, proveExit, proveTransfer, Sidechain, Transaction } from '../src/index.js';

const NAMES = ['alice', 'bob', 'carol'] as const;
type Name = (typeof NAMES)[number];
const keys = Object.fromEntries(NAMES.map((name) => [name, PrivateKey.random()])) as Record<
  Name,
  PrivateKey
>;
const pk = (name: Name) => keys[name].toPublicKey();

function short(value: { toString(): string }): string {
  const text = value.toString();
  return text.length > 18 ? `${text.slice(0, 8)}…${text.slice(-8)}` : text;
}

async function timed<T>(label: string, work: () => Promise<T>): Promise<T> {
  const start = performance.now();
  const result = await work();
  console.log(`  ${label.padEnd(24)} ${((performance.now() - start) / 1000).toFixed(1)} s`);
  return result;
}

function balances(chain: Sidechain): string {
  return NAMES.map((name) => `${name}=${chain.account(pk(name))?.balance.toString() ?? '-'}`).join(
    '  ',
  );
}

console.log('Genesis: Alice 100, Bob 40');
const chain = Sidechain.fromBalances([
  [pk('alice'), 100n],
  [pk('bob'), 40n],
]);

console.log('\nCompiling circuits');
const vk = await timed('compile', () => compile());
console.log(`  transfer vk hash         ${short(vk.transfer.hash)}`);
console.log(`  exit vk hash             ${short(vk.exit.hash)}`);

async function transfer(from: Name, to: Name, amount: number) {
  const sender = chain.account(pk(from))!;
  const tx = new Transaction({
    from: pk(from),
    to: pk(to),
    amount: UInt64.from(amount),
    nonce: sender.nonce,
  });
  const inputs = chain.transfer(tx, tx.sign(keys[from]));
  console.log(`\nTransfer ${from} -> ${to}: ${amount}`);
  const proof = await timed('prove', () => proveTransfer(inputs));
  const ok = await timed('verify', () => verify(proof, vk.transfer));
  if (!ok) throw new Error('transfer proof did not verify');
  console.log(
    `  public statement         oldRoot=${short(proof.publicInput.oldRoot)} newRoot=${short(proof.publicInput.newRoot)} txHash=${short(proof.publicInput.txHash)}`,
  );
  console.log(`  balances                 ${balances(chain)}`);
}

await transfer('alice', 'bob', 25);
await transfer('bob', 'carol', 10);

const checkpoint = chain.certify();
console.log('\nCheckpoint for epoch 0');
console.log(`  hash                     ${short(checkpoint.hash)}`);
console.log(`  states                   ${checkpoint.checkpoint.stateCount.toString()}`);

const recipient = Field(0xca401n);
const statement = checkpoint.exitStatement(pk('carol'), recipient);
const exitInputs = checkpoint.prepareExit(statement, statement.sign(keys.carol));
console.log(
  `\nExit carol -> main chain recipient ${recipient.toString()}: ${statement.amount.toString()}`,
);
const exitProof = await timed('prove', () => proveExit(exitInputs));
const exitJson = exitProof.toJSON();
const exitOk = await timed('verify (from JSON)', () => verify(exitJson, vk.exit));
if (!exitOk) throw new Error('exit proof did not verify');
console.log(`  proof size               ${exitJson.proof.length} base64 characters`);
console.log('\nAll proofs verified.');
