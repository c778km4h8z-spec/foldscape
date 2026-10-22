# Foldscape reference matrix

This file freezes the observable reference state used for the private learning
clone. It records visible behaviour and layout; it is not copied source code.

## Primary visual baseline

- Reference image: `original-default-light-2880x1646.png`
- Actual image dimensions: 2880 x 1646 px
- SHA-256: `b3ceb67325b72b763cbf9f24fb0ec2a49f3f6c22ff9ee8c90e4d38dd2f8d7cc2`
- Nominal desktop viewport for implementation: 2880 x 1680 px
- Secondary responsive viewport: 1440 x 900 px

The supplied image is 34 px shorter than the nominal viewport. Direct image
overlays therefore use 2880 x 1646, while browser layout checks also cover the
full 2880 x 1680 viewport.

The supplied image itself shows Enolase (`3ENL`). The approved product default
below remains Ubiquitin (`1UBI`), so the screenshot is the primary shell/layout
reference while protein-specific content is checked against the locked state.

## Locked default state

| State | Reference value |
| --- | --- |
| Protein | Ubiquitin (`1UBI`, 76 aa) |
| Top mode | Fold |
| Folding stage | Stage 5 / 5, Functional shape |
| Timeline | Native, 100% |
| Representation | Cartoon |
| Colour mode | Secondary structure |
| Annotations | On |
| Hydrogen bonds | Off |
| Auto-rotate | Off |
| Temperature | 300 K |
| Right tab | Live read-outs |
| Left tab | Stages |
| Theme | Light |

## Desktop composition

1. Header: Foldscape wordmark at left, Fold / Anatomy / Chemistry navigation in
   a centred pill, theme and help controls at right.
2. Left rail: protein library, Stages / Elements tabs, folding-stage list, then
   the temperature card.
3. Centre: the dominant structure viewport, floating annotations, structure
   representation rail, colour selector and camera controls.
4. Right rail: Live read-outs / About this protein tabs, folding-funnel chart,
   force summary and sequence card.
5. Bottom: folding timeline beneath the viewport and four live metric cards to
   its right.

## Protein catalogue

| PDB | Name | Displayed length | Tag |
| --- | --- | ---: | --- |
| 1UBI | Ubiquitin | 76 aa | Fast folder |
| 1EJG | Crambin | 46 aa | Disulfides |
| 1LCD | Lac Repressor Headpiece | 51 aa | All helix |
| 1A8O | HIV Capsid Domain | 70 aa | All helix |
| 3AID | HIV-1 Protease | 198 aa | Homodimer |
| 1AKE | Adenylate Kinase | 214 aa | Hinged |
| 3MHT | DNA Methyltransferase M.HhaI | 327 aa | Large alpha/beta |
| 1PWC | DD-Transpeptidase | 345 aa | Large alpha/beta |
| 3ENL | Enolase | 436 aa | Barrel |
| 2BEG | Amyloid-beta Fibril | 130 aa | Misfold |

## Visible controls and states

- Left tabs: Stages, Elements.
- Right tabs: Live read-outs, About this protein.
- Representations: Cartoon, Surface, Trace, Atoms, Sticks.
- Camera: Front, Top, Side, reset and screenshot.
- View toggles: hydrogen bonds, annotations and auto-rotate.
- Timeline: jump to start, step back, play/pause, step forward, jump to native,
  scrubber and speed selector.
- Structure annotations: alpha helix, beta sheet, hydrophobic core and flexible
  loop, each with a leader line anchored to the current 3D position.

## Reference Ubiquitin read-outs

- Folding funnel: -6.6 kcal/mol and 100% native contacts.
- Forces: 56 / 56 H-bonds, 179 / 179 contacts, 7 / 7 salt bridges,
  0 disulfides.
- Temperature: 300 K, Folded, melting point approximately 329 K.
- Native metrics: RMSD 0.00 A, radius 11.5 A, surface 4,440 A2 and 56 H-bonds.
- Example residue detail: Glycine 10, polar, beta-sheet, B-factor 28.5.

## Evidence boundary

PDB coordinates, residue identities, atom records, B-factors and deposited
secondary-structure records are treated as structure data. The interpolation
between stages, folding energy path and pedagogical read-outs remain labelled
as an illustrated model unless independently derived and validated.
