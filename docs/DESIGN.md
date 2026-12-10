# Design

This document specifies the data model and the two circuits, and maps each
attack the circuits must stop to the constraint (and the test) that stops it.

## Model

The sidechain is account based. Its state is a single Merkle root.

| Object      | Fields                                              | Hash                                  |
| ----------- | --------------------------------------------------- | ------------------------------------- |
| Account     | `publicKey`, `balance: UInt64`, `nonce: UInt32`     | `Poseidon('ZkscAccount', fields)`     |
| Transaction | `from`, `to`, `amount: UInt64`, `nonce: UInt32`     | `Poseidon('ZkscTransaction', fields)` |
| Checkpoint  | `epoch: UInt32`, `statesRoot`, `stateCount: UInt32` | `Poseidon('ZkscCheckpoint', fields)`  |

- **Ledger tree** (height 20, 524,288 slots). Leaf `i` is the hash of the
  account in slot `i`, or `0` if the slot is unused. Slots are assigned in
  order and never reused.
- **States tree** (height 10, 512 leaves). One per epoch. Leaf `j` is the
  ledger root after the `j`-th transfer of the epoch; leaf 0 is the root the
  epoch started from.
- **Checkpoint.** Closes an epoch. Its hash is the value posted to the main
  chain. `stateCount - 1` is the index of the epoch's last state.

Every Poseidon hash carries a distinct prefix, and every signed message starts
with a distinct domain tag (`zksc/transfer`, `zksc/exit`, encoded as a field
element), so no hash or signature can be reinterpreted as another kind.

## Transfer circuit

**Public input** `TransferStatement { oldRoot, newRoot, txHash }`

**Private input** the transaction, the sender's signature, the sender account
and its path, the receiver account (or a fresh one), an `isNew` flag and the
receiver's path.

Constraints:

1. `from` and `to` are not the empty key, `from != to`, `amount > 0`.
2. `txHash == hash(tx)`.
3. `signature` verifies under `from` for `[tag, ...tx]`.
4. `senderPath.root(hash(sender)) == oldRoot`, `sender.publicKey == from`,
   `sender.nonce == tx.nonce`, `sender.balance >= amount`.
5. `mid = senderPath.root(hash(sender - amount, nonce + 1))`.
6. `receiver.publicKey == to`. If `isNew`, the receiver is empty
   (balance 0, nonce 0) and its leaf is `0`, otherwise its leaf is
   `hash(receiver)`. `receiverPath.root(leaf) == mid`. The two paths have
   different indices.
7. `receiverPath.root(hash(receiver + amount)) == newRoot`.

The receiver's path is checked against the intermediate root `mid`, not
`oldRoot`. Any two slots share path nodes: the receiver's path always contains
one node that covers the sender's slot, and that node has to reflect the debit.
Only `mid` does. Checking both paths against `oldRoot` would let the credit be
computed over the sender's pre-debit leaf, which undoes the debit.

The receiver's balance is added with a range-checked `UInt64.add`, so a credit
that overflows cannot be proven.

## Exit circuit

**Public input** `ExitStatement { checkpointHash, leafIndex, owner, recipient, amount }`

**Private input** the checkpoint, the path of the last state in the states
tree, that state's root, the owner's account and its path, and the owner's
signature.

Constraints:

1. `hash(checkpoint) == checkpointHash` and `stateCount > 0`.
2. `statePath.index == stateCount - 1` and
   `statePath.root(stateRoot) == checkpoint.statesRoot`.
3. `owner` is not the empty key, `account.publicKey == owner`,
   `accountPath.index == leafIndex`,
   `accountPath.root(hash(account)) == stateRoot`.
4. `amount > 0` and `account.balance == amount`.
5. `signature` verifies under `owner` for `[tag, ...statement]`.

The main-chain contract that verifies exit proofs must also:

- accept only `checkpointHash` values it has certified, and
- record each paid `(checkpointHash, leafIndex)` and refuse it a second time.

Keying exits by slot rather than by public key means each slot can be paid
once even if an operator were to put the same key in two slots.

## Threat model

| Attack                                                   | Stopped by                                | Test                                                                 |
| -------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------- |
| Claim a `newRoot` that does not follow from the transfer | transfer 7                                | `a newRoot that does not follow from the transfer`                   |
| Spend without the sender's key                           | transfer 3                                | `a signature from anyone but the sender`                             |
| Change the amount after signing                          | transfer 2, 3                             | `signature does not transfer to a modified transaction`              |
| Spend more than the balance                              | transfer 4                                | `spending more than the sender holds`                                |
| Lie about the sender's balance                           | transfer 4 (path check)                   | `a sender balance that is not in the old state`                      |
| Replay a signed transfer                                 | transfer 4 (nonce), 5 (nonce + 1)         | `replaying an already-used nonce`                                    |
| Mint by "opening" an existing account                    | transfer 6                                | `pretending an existing receiver is a new account`                   |
| Mint by opening an account with a balance                | transfer 6                                | `opening a new account with a non-zero balance`                      |
| Credit someone other than `to`                           | transfer 6                                | `crediting a different account than tx.to`                           |
| Burn to the empty key, self-transfer, zero amount        | transfer 1                                | `the empty public key as receiver` and the next two                  |
| Exit with a balance from an earlier state of the epoch   | exit 2 (`index == stateCount - 1`)        | `an exit against an earlier state in which the owner held more`      |
| Exit more, or less, than the balance                     | exit 4                                    | `claiming more than the balance`, `claiming less than the balance …` |
| Redirect an exit to another recipient                    | exit 5 (statement is signed)              | `redirecting the payout after the owner signed`                      |
| Exit someone else's account                              | exit 3, 5                                 | `claiming someone else's account`                                    |
| Exit an account that is not in the state                 | exit 3                                    | `an account that is not in the last state`                           |
| Exit against a state that is not in the checkpoint       | exit 2                                    | `a state root that is not in the checkpoint`                         |
| Exit against a different checkpoint                      | exit 1                                    | `a checkpoint other than the one in the statement`                   |
| Exit the same slot twice                                 | main-chain contract, keyed by `leafIndex` | out of scope (contract)                                              |
| Reuse a transfer signature as an exit signature          | signature domain tags                     | `a signature without the exit tag is not a valid exit signature`     |

## What is not proven

- **Validity of a whole epoch.** Each transfer has its own proof, but nothing
  in-circuit ties a checkpoint's states tree to a sequence of valid transfer
  proofs. Whoever certifies a checkpoint has to verify those proofs (or trust
  the operator). Folding the transfer proofs into one recursive epoch proof,
  verified together with the checkpoint, would remove that trust.
- **Data availability.** Users need their account and its path to exit. If the
  operator withholds the ledger, users cannot build exit proofs.
- **Hiding.** Balances, nonces and paths are private, but `txHash` is an
  unsalted hash of low-entropy values. A verifier who can guess the keys and
  amount can confirm a guess. A salt in the transaction would fix this.
- **Deposits.** Funds enter only through the genesis ledger. Main-chain to
  sidechain deposits (forward transfers) are not modelled.
