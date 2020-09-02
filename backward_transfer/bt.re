/* Boilerplate importing snarky functions */
module Universe = (val Snarky_universe.default());
open! Universe.Impl;
open! Universe;
let statement = InputSpec.[ (module Hash), (module Hash), (module Hash), (module Hash)];

module Witness = Field;


/* This is the definition of our zk-SNARK. We are saying */

let main = (exiter_balance: Witness.t, exiter_addr, last_state_hash, checkpoint_hash, h, ()) => {
    Field.assertEqual(Hash.hash([| exiter_addr, last_state_hash, checkpoint_hash |]), h); /* hash equality */
    check_transaction(last_state_hash, checkpoint_hash); /* last state transaction belongs to the checkpoint by merkle membership proof*/
    check_balance_last_state(last_state_hash, exiter_addr, exiter_balance); /* merkle membership proof of receive/send transaction after which exiter_balance is the balance of exiter */
};
  

/* Finally we call runMain which sets our program up for use with
   snarkyjs */
runMain(statement, (module Witness), main);
