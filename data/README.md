# Local structure data

The ten `.pdb` files in this directory are local snapshots downloaded from the
RCSB Protein Data Bank for offline rendering. Foldscape does not fetch structure
data at runtime.

## Structure selection

| PDB | Model | Primary protein chains | Context chains | Resolved protein residues |
| --- | ---: | --- | --- | ---: |
| 1UBI | 1 | A | — | 76 |
| 1EJG | 1 | A | — | 46 |
| 1LCD | 1 | A | DNA B, C | 51 |
| 1A8O | 1 | A | — | 70 |
| 3AID | 1 | A, B | — | 198 |
| 1AKE | 1 | A | — | 214 |
| 3MHT | 1 | A | DNA C, D | 327 |
| 1PWC | 1 | A | — | 345 |
| 3ENL | 1 | A | — | 436 |
| 2BEG | 1 | A–E | — | 130 |

`1A8O` contains four MSE residues stored as protein `HETATM` records; retaining
them produces the complete 70-residue structure. Water records are intentionally
excluded. Other ligands, cofactors and ions are parsed as context for the later
Anatomy and Chemistry modes.

## Snapshot checksums

| File | SHA-256 |
| --- | --- |
| 1EJG.pdb | `115e25b3c80a72b51cda981575f9917309140c5c4249f81bcc0ad245f17c6f18` |
| 1LCD.pdb | `c25dd8657b218d628490d57bdd24dfc702e1e42565a8a3f7956ceeef717ca780` |
| 1A8O.pdb | `b0b4bf0d52c313047d5d7a7b188bf07a66a57c480db8ec4680f29461f18cbe4e` |
| 3AID.pdb | `2d6d3befc32e029d02f49532347d756a9f83f6e6431001b0af4aad149d396504` |
| 1AKE.pdb | `651e952f55f1317f50f4e82b7f0e99053397032cd8da5b2896f79d0af9f619a9` |
| 3MHT.pdb | `033ae611249fc17b0bd5bf423d6b18a1ea60e05f5e29686163034dd9f0e03c70` |
| 1PWC.pdb | `58a28af141d09ac7ce29564ffb4af34d183f94baf4adb29ea72bb64080d51cdf` |
| 2BEG.pdb | `f5fcd55bdcd86c25dbca6bdb4baebb1627cef80259aadcd66356e92fa24c64c0` |

The existing `1UBI.pdb` and `3ENL.pdb` snapshots predate this phase and are
covered by the parser/count tests rather than this download checksum ledger.
