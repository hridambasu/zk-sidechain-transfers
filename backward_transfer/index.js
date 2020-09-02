const { bn128 } = require('snarkyjs-crypto');
const Snarky = require('snarkyjs');
const snarky = new Snarky("./bt.exe");

const exiter_balance = bn128.Field.ofInt(100);
const exiter_addr = bn128.Hash.hash(bn128.Field.ofInt(0x0123387724615b281982302BD8e1B243e0B10176));
const last_state_hash = bn128.Hash.hash(bn128.Field.ofInt(0x0123387724615b281982302BD8e1B243e0B10177));
const checkpoint_hash = bn128.Hash.hash(bn128.Field.ofInt(0x0123387724615b281982302BD8e1B243e0B10178));
const hash_tx = bn128.Hash.hash([exiter_addr, last_state_hash, checkpoint_hash]);

const statement = [exiter_addr, last_state_hash, checkpoint_hash, hash_tx];

snarky.prove({
    statement: statement,
    witness: exiter_balance.toString()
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
