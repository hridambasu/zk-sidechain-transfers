# zk-sidechain-transfers

[![CI](https://github.com/hridambasu/zk-sidechain-transfers/actions/workflows/ci.yml/badge.svg)](https://github.com/hridambasu/zk-sidechain-transfers/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![o1js](https://img.shields.io/badge/o1js-3.1-6f42c1.svg)](https://github.com/o1-labs/o1js)

Zero-knowledge circuits for an account-based sidechain, written in
[o1js](https://github.com/o1-labs/o1js):

- **Private transfer.** Proves that a signed transfer moves the ledger from
  one Merkle root to the next, without revealing balances, nonces or the
  accounts' positions in the tree.
- **Exit (backward transfer).** Proves that an account holds a given balance in
  the last state of a checkpoint posted to the main chain, and that its owner
  authorised paying it out to a specific main-chain recipient.

Around the circuits sits a small off-chain model: a ledger that validates
transfers and produces the circuit inputs, and a sidechain operator that groups
states into epochs and certifies checkpoints.

## How it works

```mermaid
flowchart LR
    G[Genesis ledger] -->|transfer proof| S1[State 1]
    S1 -->|transfer proof| S2[State 2]
    S2 -->|transfer proof| SN[State n]
    SN --> C[Checkpoint<br/>root of states 0..n]
    C -->|hash posted| M[(Main chain)]
    C -->|exit proof against state n| M
```

1. The ledger is a Merkle tree of accounts `(publicKey, balance, nonce)`.
2. Each transfer is signed by its sender and proven with the **transfer
   circuit**. The public statement is `(oldRoot, newRoot, txHash)`.
3. The operator records the ledger root after every transfer. Closing an epoch
   builds a Merkle tree over those roots; its root, the epoch number and the
   number of states form the **checkpoint**, whose hash goes to the main chain.
4. To withdraw, an owner signs an exit statement naming a recipient and proves
   it with the **exit circuit** against the checkpoint's **last** state.

### Transfer circuit

| Public input | Meaning                                            |
| ------------ | -------------------------------------------------- |
| `oldRoot`    | Ledger root before the transfer                    |
| `newRoot`    | Ledger root after the transfer                     |
| `txHash`     | Poseidon commitment to `(from, to, amount, nonce)` |

The proof shows that the sender signed the transaction, owns an account in
`oldRoot` with a matching nonce and enough balance, and that debiting the
sender and crediting the receiver (opening a fresh account for them if needed)
yields exactly `newRoot`.

### Exit circuit

| Public input     | Meaning                                                  |
| ---------------- | -------------------------------------------------------- |
| `checkpointHash` | Checkpoint posted to the main chain                      |
| `leafIndex`      | Ledger slot being withdrawn; the main chain pays it once |
| `owner`          | Account owner's public key                               |
| `recipient`      | Main-chain destination, as a field element               |
| `amount`         | The account's full balance in the last state             |

The proof shows that the state is the checkpoint's **last** one (so an owner
cannot exit with a larger balance from earlier in the epoch), that the owner's
account in that state holds exactly `amount`, and that the owner signed this
statement (so nobody can redirect the payout).

The full constraint list, the attacks each one stops and the matching tests
are in [docs/DESIGN.md](docs/DESIGN.md).

## Getting started

Requires Node.js 22.19.5 or later.

```sh
git clone https://github.com/hridambasu/zk-sidechain-transfers.git
cd zk-sidechain-transfers
npm install

npm test            # unit tests, including both circuits with full constraint checks (~20 s)
npm run analyze     # circuit sizes by gate type
npm run demo        # two transfers, a checkpoint and an exit, proven and verified
npm run test:prove  # real proofs, verification and tamper checks
```

The first `demo` or `test:prove` run compiles both circuits and caches the keys
in `~/.cache/o1js`; later runs reuse them.

## Usage

```ts
import { Field, PrivateKey, UInt32, UInt64 } from 'o1js';
import { compile, proveExit, proveTransfer, Sidechain, Transaction } from './src/index.js';

const alice = PrivateKey.random();
const bob = PrivateKey.random();
const chain = Sidechain.fromBalances([
  [alice.toPublicKey(), 100n],
  [bob.toPublicKey(), 40n],
]);

const keys = await compile();

// Alice pays Bob 25. The ledger validates the transfer and returns the circuit inputs.
const tx = new Transaction({
  from: alice.toPublicKey(),
  to: bob.toPublicKey(),
  amount: UInt64.from(25),
  nonce: UInt32.from(0),
});
const transferProof = await proveTransfer(chain.transfer(tx, tx.sign(alice)));

// Close the epoch, then Bob withdraws his 65 to a main-chain address.
const checkpoint = chain.certify();
const exit = checkpoint.exitStatement(bob.toPublicKey(), Field(0xb0bn));
const exitProof = await proveExit(checkpoint.prepareExit(exit, exit.sign(bob)));
```

Invalid operations (overdrafts, stale nonces, bad signatures and so on) throw a
`LedgerError` with a specific `code` before any proving starts. To run a
circuit against its inputs without proving, use `checkTransfer` or `checkExit`.

## Benchmarks

Circuit sizes from `npm run analyze`:

| Circuit  | Rows  | Poseidon | Public input |
| -------- | ----- | -------- | ------------ |
| transfer | 1,685 | 1,012    | 3 fields     |
| exit     | 874   | 407      | 6 fields     |

Timings from `npm run demo` on a 2-vCPU Linux VM with Node 22:

| Step                           | Time    |
| ------------------------------ | ------- |
| Compile both circuits (cold)   | 84 s    |
| Compile both circuits (cached) | 4.6 s   |
| Prove a transfer               | 42 s    |
| Prove an exit                  | 43 s    |
| Verify a proof                 | 3-4 s   |
| Proof size (JSON, base64)      | 31.9 kB |

The first proof of a session takes about 20 s longer while the prover keys
load.

## Project layout

```
src/
  constants.ts          tree heights, hash prefixes, signature domains
  model/                Account, Transaction, Checkpoint, Merkle witness types
  circuits/transfer.ts  TransferStatement, TransferProgram
  circuits/exit.ts      ExitStatement, ExitProgram
  state/ledger.ts       off-chain ledger: validation and circuit inputs
  state/sidechain.ts    epochs, checkpoints and exit inputs
  prover.ts             compile, prove, and constraint-checked dry runs
test/
  unit/                 model, ledger and sidechain tests; both circuits against honest and forged inputs
  integration/          real proofs
scripts/
  demo.ts               end-to-end walkthrough
  analyze.ts            circuit size report
docs/DESIGN.md          constraints, threat model, limitations
```

## Limitations

This is a research prototype. It has not been audited and should not hold real
funds.

- Each transfer is proven on its own; nothing yet proves that a checkpoint's
  states follow from valid transfers. A recursive epoch proof would close that
  gap.
- Users need the ledger data to build exit proofs, so an operator that
  withholds it can block exits.
- `txHash` is unsalted, so someone who can guess a transfer's details can
  confirm the guess.
- Main-chain deposits are not modelled; balances start in the genesis ledger.

See [docs/DESIGN.md](docs/DESIGN.md#what-is-not-proven) for details.

## History

The project started in 2020 as two ReasonML circuits, `ptx` and
`backward_transfer`, built on `snarky_universe` and the early native SnarkyJS
bindings, with contributions from ayushkaul.
That toolchain has since been retired. In 2026 the circuits were rewritten in
o1js, its successor, and the open items from the prototype were completed:
sender signatures, empty-key checks and Merkle membership proofs for exits. The
original code remains in the git history.

## License

[MIT](LICENSE)
