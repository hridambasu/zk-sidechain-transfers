/* Boilerplate importing snarky functions */
module Universe = (val Snarky_universe.default());
open! Universe.Impl;
open! Universe;
let statement = InputSpec.[ (module Hash), (module Hash), (module Field), (module Hash)];

module Witness = {
  type t = ((Field.t, Field.t), (Field.t, Field.t));

  module Constant = {
    [@deriving yojson]
    type t = ((Field.Constant.t, Field.Constant.t), (Field.Constant.t, Field.Constant.t));
  };
  let typ : Typ.t(t, Constant.t) = Typ.tuple2(Typ.tuple2(Field.typ, Field.typ), Typ.tuple2(Field.typ, Field.typ));
};

let assertSenderState = (sender_old_balance, sender_new_balance, transfer_amount) => {
  let result = Field.add(sender_new_balance, transfer_amount);
  Field.assertEqual(Hash.hash([|sender_old_balance|]), Hash.hash([|result|]));
};

let assertReceiverState = (receiver_old_balance, receiver_new_balance, transfer_amount) => {
  let result = Field.sub(receiver_new_balance, transfer_amount);
  Field.assertEqual(Hash.hash([|receiver_old_balance|]), Hash.hash([|result|]));
};

let assertBalance = (sender_bal: Field.t, trans_amt) => {
    let sender_bal_bits = Field.toBits(~length=32, sender_bal);
    let trans_amt_bits = Field.toBits(~length=32, trans_amt);
    Bool.assertTrue(
    Integer.(>=)(Integer.ofBits(sender_bal_bits), Integer.ofBits(trans_amt_bits))
    );
};

/* This is the definition of our zk-SNARK. We are saying
  "Sender's balance is greater than or equal to the transfer amount." */
let main = (((sender_old_balance, sender_new_balance), (receiver_old_balance, receiver_new_balance)): Witness.t,
           sender_addr, recv_addr, transfer_amount, h, ()) => {

    Field.assertEqual(Hash.hash([| sender_addr, recv_addr, transfer_amount |]), h);
    assertBalance(sender_old_balance, transfer_amount);
    assertSenderState(sender_old_balance, sender_new_balance, transfer_amount);
    assertReceiverState(receiver_old_balance, receiver_new_balance, transfer_amount);
    /*ToDo: assert sender and receiver address is not zero address*/
    /*ToDo: Signature verification of sender*/
    
};
  

/* Finally we call runMain which sets our program up for use with
   snarkyjs */
runMain(statement, (module Witness), main);
