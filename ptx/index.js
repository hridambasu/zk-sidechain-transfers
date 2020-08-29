const { bn128 } = require('snarkyjs-crypto');
const Snarky = require('snarkyjs');
const snarky = new Snarky("./ptx.exe");

const transfer_amount = bn128.Field.ofInt(5);
const sender_balance = bn128.Field.ofInt(10);
var sen = "Sender";
var recv = "Receiver";
const sender_addr = bn128.Field.ofString(sen);
const recv_addr = bn128.Field.ofString(recv);
const hash_tx = [bn128.Hash.hash([sender_addr, recv_addr, transfer_amount])];

const statement = [sender_addr, recv_addr, transfer_amount, hash_tx];

snarky.prove({
    statement: statement,
    witness: sender_balance
}).then((proof) => {
    console.log("Created proof:\n" + proof + "\n");
    return snarky.verify({
        statement: statement,
        proof: proof
    });
}, console.log).then((verified) => {
    console.log("Was the proof verified? " + verified);
    if (verified) {
        process.exit(0);
    } else {
        process.exit(1);
    }
}, () => { process.exit(1); });
