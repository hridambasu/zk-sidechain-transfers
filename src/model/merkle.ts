import { MerkleWitness } from 'o1js';
import { CHECKPOINT_HEIGHT, LEDGER_HEIGHT } from '../constants.js';

/** Authentication path for an account leaf in the ledger tree. */
export class LedgerWitness extends MerkleWitness(LEDGER_HEIGHT) {}

/** Authentication path for a state root in a checkpoint's tree of state roots. */
export class CheckpointWitness extends MerkleWitness(CHECKPOINT_HEIGHT) {}
