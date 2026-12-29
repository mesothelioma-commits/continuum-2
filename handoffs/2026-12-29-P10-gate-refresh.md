# Phase 10 gate refresh | 29 December 2026

Local main. The tested implementation is a480cc59c67d5e490ec83cfee970d6f1f87642dc. Its [clean CI](../evidence/P10/P10.5-ci.txt) passed after two failed attempts documented in [P10.5](../evidence/P10/P10.5.md). All four planted faults were caught and INT-14 passed. The 11-T15 matrix was reconciled with the successful run. No push, deployment, real provider, real data or live service was involved.

The [gate](../evidence/P10/P10.5-gate.txt) remains blocked. On the next extended test pass run the fresh hour using the P10.5 reproduction notes and preserve the older hour separately. Do not run another browser job or CI concurrently. Fill out the remaining [gallery variants](../evidence/P10/gallery.md). Keep the [physical input, assistive software, sustained play and first-use checks](../evidence/P10/observations.md) distinct. The opt-in performance samples were skipped. Do not mark P10 verified from simulated devices.

For the local index use `python -I tools/p10/gallery.py --write` and `node tools/p10/gallery_check.mjs`. Then rerun `python -I tools/p10/gate_check.py` and `python -I tools/verify-kit.py`. Work remains local.
