import { Field, Poseidon, Struct, UInt32 } from 'o1js';
import { HashPrefix } from '../constants.js';

/**
 * A checkpoint closes an epoch of the sidechain. Its hash is what gets posted
 * to the main chain.
 *
 * - `statesRoot` is the root of a Merkle tree whose leaves are the ledger
 *   roots of the epoch, in order: the root the epoch started from, then the
 *   root after each transfer.
 * - `stateCount` is the number of leaves in that tree. Leaf `stateCount - 1`
 *   is the epoch's last state, which is the only state an exit can be
 *   proven against.
 */
export class Checkpoint extends Struct({
  epoch: UInt32,
  statesRoot: Field,
  stateCount: UInt32,
}) {
  hash(): Field {
    return Poseidon.hashWithPrefix(HashPrefix.checkpoint, Checkpoint.toFields(this));
  }
}
