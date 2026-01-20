## Transparency and commitment invariants

The following invariants are **normative** for `rb.v1` bundles and their associated transparency log records. They MUST hold for all conforming implementations.

### Committed leaf paths (bundle-level)

The Merkle commitment for a `rb.v1` bundle is defined over the following JSON Pointer–style leaf paths, in this exact set:

- `/query`
- `/inquiry/questions`
- `/inquiry/answers`
- `/debate/debate_config`
- `/debate/debate_output`
- `/evidence_context/pack`
- `/display/what_user_saw`
- `/revision`
- `/privacy/redaction_manifest`

No other paths are required for the bundle-level commitment; additional fields MAY exist in the bundle but are not covered by the primary commitment unless explicitly added in a future version.

### Canonicalization

`JCS(value)` is RFC8785-style JSON Canonicalization (subset):

- stable key ordering (sort keys)
- no whitespace
- UTF-8
- normalize all strings to Unicode NFC
- reject NUL (`\u0000`) in any string

All hashes and signatures defined below operate on the UTF-8 bytes of `JCS(value)` where applicable.

### Hash constructions

Leaf hash:

\[
\text{leaf\_hash}(\text{path}, \text{value}) = \mathrm{SHA256}(\text{"leaf:"} \, || \, \text{path} \, || \, "\0" \, || \, \mathrm{JCS}(\text{value}))
\]

Internal bundle node:

\[
\text{bundle\_node}(\text{left}, \text{right}) = \mathrm{SHA256}(\text{"node:"} \, || \, \text{left} \, || \, \text{right})
\]

with **duplicate-last rule** if there is an odd number of children at any level (the last child is duplicated to form a pair).

Bundle Merkle root:

\[
\text{bundle\_merkle\_root} = \mathrm{merkle}(\text{bundle\_leaf\_hashes}, \text{bundle\_node})
\]

Bundle hash:

\[
\text{bundle\_hash} = \mathrm{SHA256}(\text{"bundle:rb.v1"} \, || \, "\0" \, || \, \text{bundle\_merkle\_root\_bytes})
\]

where `bundle_merkle_root_bytes` is the raw 32‑byte SHA-256 value of the Merkle root.

### Ledger constructions (transparency log)

Log leaf hash:

\[
\text{logleaf\_hash}(\text{commitment\_record}) = \mathrm{SHA256}(\text{"logleaf:"} \, || \, \mathrm{JCS}(\text{commitment\_record}))
\]

Log internal node:

\[
\text{lognode}(\text{left}, \text{right}) = \mathrm{SHA256}(\text{"lognode:"} \, || \, \text{left} \, || \, \text{right})
\]

with duplicate-last rule if odd at any level (same as the bundle tree).

Ledger Merkle root:

\[
\text{ledger\_root} = \mathrm{merkle}(\text{logleaf\_hashes}, \text{lognode})
\]

### Signatures

Ed25519 signatures are verified over the **JCS serialization** of the signed object, using the included public key in the object:

- Publisher public key for the commitment record.
- Ledger public key for the Signed Tree Head (STH).

Formally, for a given JSON object `obj` and Ed25519 public key `pk` stored inside `obj`:

1. Compute `msg = UTF8(JCS(obj))`.
2. Verify `Ed25519.Verify(pk, msg, sig)` using the provided signature field.


