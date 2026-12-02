# Commit hash map (identity rewrite before publication)

Before the repository was published, the author and committer of every commit were changed to the author's public GitHub identity (Anirudh Kaushik, 352910414+AnirudhKaushik0211@users.noreply.github.com). Nothing else changed: every commit keeps its message, its file tree (same tree hash) and its place in the order, and there are 33 commits before and after. Because the identity is part of each commit, every commit hash changed. The table maps old to new, oldest first, so the pre-registration order (gates, then corpus, then runs) can be checked against the new hashes.

## Where old hashes still appear

- Updated to the new hashes: README.md, docs/EVAL-REPORT.md, docs/eval/ADDENDUM-RESULTS.md, docs/eval/CONTAMINATION-NOTE.md, docs/eval/EXTERNAL-BENCHMARK-PROTOCOL.md, docs/eval/REAL-CONTRACT-BENCHMARK.md, eval/PREREG.md, the amendments and verdict sections of docs/eval/GATES.md, and the commit lookups in test/prereg.test.cjs and eval/external-benchmark/run-external.cjs.
- The FROZEN region of docs/eval/GATES.md cites no commit hash and was not touched (its SHA-256 still equals the value in eval/gates.json).
- Left unchanged on purpose, read them through this table:
  - eval/gates.json field gatesCommit (7351466 = 4292eab now). The pre-registration check refuses any change to gates.json after its commit, so the file stays byte-identical.
  - eval/lib/contaminated.json note (5e912fc). Guard data, kept as committed.
  - Result files written by the runs (eval/results/*.json fields head and gatesCommit; eval/external-benchmark/results/external-run.json and external-summary.json fields toolCommit, head and protocolCommit). They record what the run saw at the time; editing them would alter measurement records.
- Commit messages are unchanged, so a message may cite an old hash (for example "single run from 623a7b8"). Use the table.

## Map

| # | old | new | old (full) | new (full) | subject |
|---|---|---|---|---|---|
| 1 | 8329f24 | 66ec8c7 | 8329f24e727f5db7652f1a59e201c9f1399cb3f7 | 66ec8c781797eae80a89eb4af36aa6a132601372 | chore: init repo with .gitignore for key/env files |
| 2 | 7351466 | 4292eab | 735146682372933c13127ae7fcbcf7df785528b1 | 4292eab1dc64600f0bcde14ff805edda2d682f70 | docs: pre-register eval gates (G1-G19 core), committed before any corpus authoring or meas |
| 3 | cefb522 | 31da93b | cefb52211cf884bf07e0e50e9643fb3354bb066d | 31da93b3229b67cefaf7e09b82767fb8a31c0026 | feat: foundations, redaction, ingestion, segmentation, number extraction |
| 4 | e76d99d | 6f3c959 | e76d99ddb4171d66a6f59d41a043ef55b61c3ec4 | 6f3c9594aab19189b4849dc25434a44126a84bef | feat: analysis pipeline, checklists, grounding, cost calculators |
| 5 | 50106da | 612544d | 50106da825f7b2c6b45c26734af3b79ff5eb8d58 | 612544d3e255c856d9cb66ee2466aecb117b6e5d | chore: vendor model and runtime assets |
| 6 | 5a7634e | 6e1e07a | 5a7634ede8e1716194edff9d60f87a93e2496990 | 6e1e07a9cdcad5d37cb9ff6bfd76cb2ed1306299 | feat: UI, export, worker, server, smoke tooling |
| 7 | 1935ffe | 5f053b1 | 1935ffe91e87c6dc58721dd8fc095839774f1afb | 5f053b1b1a627fc4bda0c80108bb0817c9196bac | feat: synthetic core corpus, dev/held-out split, gates.json and PREREG.md (pre-registratio |
| 8 | 8d65465 | f98fa84 | 8d65465d62facc65cb697340b81231a1ddc1be05 | f98fa840ca9f3c333426969f583f8dade067093c | feat: synthetic addendum corpus (deadline, vague, buried, balance, version pairs); no meas |
| 9 | 6ff7165 | ce085e7 | 6ff7165086e5e25d094bfa806fc5e0472ec67986 | ce085e7c742108877f41e95862d0f7728f32d899 | tune: freeze parameters before held-out run |
| 10 | 02826d2 | 981f88b | 02826d2d4fe9417cdaa3bbee69374db8271a3bc7 | 981f88be411e0b620a974554fed9de436e16de9f | test: single held-out run (browser runtime, rules and model modes in one invocation) |
| 11 | e019e43 | e26b388 | e019e43dbcc533ab7c873ab0f06f5bbe6c764667 | e26b388c0acd08114333bbfea05bae8367516edf | docs: verdict table (GATES.md section 6 only) |
| 12 | b205812 | 308d15c | b205812bd63958f49d55e0d05d521945df32fda7 | 308d15ce1494a795960faba80d24dccdac6fcaf7 | docs: GATES.md AMENDMENT 1, addendum gates pre-registered (G20-G30); no addendum measureme |
| 13 | fbef0d7 | 0dc10c2 | fbef0d79edc8ee2bfc978f352dedfedd167feb79 | 0dc10c24e57201eef69f7d699a6e8a15a94d70bf | fix: GATES.md BOM removed and prereg gate-table check scoped to the frozen region |
| 14 | d70e616 | d2365e1 | d70e61663545bf16968cc39e3d8f1c27423a40b0 | d2365e1a7b6851b75a25afbfd293d1071ae4f838 | feat: addendum Tier 1 (feat-A1) - jargon, vague wording, location, true cost, deadline + . |
| 15 | 5e912fc | 8859f71 | 5e912fc5bbe1e40ad81bc8c177894ce7d6bab261 | 8859f716b16e7a4a1c1f73aff8da5d289f60ffca | feat: addendum feat-A2 - party roles, balance meter with indemnity/cap flags and Your side |
| 16 | 623a7b8 | d8c1580 | 623a7b82c823803b0a71f7ac30e517022a0e6a90 | d8c158005ffc21ffcaedc9d59c52f4d90c75e29d | feat: addendum feat-A3 - Indian-law notes (5 cited entries, Model Tenancy Act excluded), l |
| 17 | 03a3d56 | 2252e7f | 03a3d567aba75d1f1196501807ae8918d9d5c9ea | 2252e7f9996de87bc0d0d6edd36bf3867a0b7a1a | docs: addendum results G20-G30 (single run from 623a7b8; PASS G20 G20b G21 G21b G22 G23 G2 |
| 18 | c521ab8 | e04f09c | c521ab8283da8b41b45f7cfb7c37179cac2d496c | e04f09caaa4bf01b5a9bb7bfc8681204fe4c45c1 | feat: 4 fresh held-out addendum replacements (balance-07, balance-08, balance-09, pair-loa |
| 19 | fdb1e5b | a3e6217 | fdb1e5b251378530a2bc0e8ca53b8ef67ba7d091 | a3e6217d51db7a5a329103be6561d9df5c7d709c | fix: core fixes on dev only (numbers, cost inputs, missing-clause wording, doc type, addre |
| 20 | 03ec0df | 7fb3a52 | 03ec0df5826f181d87825e0f266a8e261805d369 | 7fb3a5279ad56046f0ea66966ee130a7caae1a01 | feat: fresh held-out set heldout-v2 (16 documents, same per-type counts as the core held-o |
| 21 | de5c595 | 1b977f7 | de5c5952de9c83d3fee61926d279346f8bc20c12 | 1b977f79a6a9771fe10ff0ca448118adf651eeb6 | feat: heldout-v2 split in the core runner and preflight (single run, own manifest, AMENDME |
| 22 | 6880d6c | 5cd9fa2 | 6880d6ca09ff525266f76c9ce6b15585117bc1e5 | 5cd9fa2e0bde3f2530616bc28f68389827b499ac | docs: GATES.md AMENDMENT 2 (run 2 on heldout-v2, same G1-G19 thresholds, exactly one run)  |
| 23 | cfce4d6 | 2159363 | cfce4d603aaf04ef37734495f3a9aac5402f4c9b | 2159363242105fee4bc3e10d8adf500c1ed12494 | test: run 2, single heldout-v2 run (browser runtime, rules and model modes in one invocati |
| 24 | 6821cbd | ecaa6b8 | 6821cbdd984b6bf8dfe26e31285d3a4ceafdeac3 | ecaa6b809e0868ca0b91be4c4d9a7a4326c03b03 | test: balance and compare gates measured once on the uncontaminated addendum held-out set  |
| 25 | 8b2f19e | dbc6fe1 | 8b2f19e7886d70b1681cd3ef3df3d0223634a7f8 | dbc6fe1662add583504c6a049febb33fa3125add | docs: run-2 verdict table next to run 1 (GATES.md section 7), G16/G17 smoke results, READM |
| 26 | c559ad9 | aa71a6a | c559ad975b10cff8aa2e3ee76839faecfb96c456 | aa71a6a95accb789a16de0e24f989129608ab8e8 | docs: screenshots, README, eval report. Ran: node scripts/screenshots.cjs 15/15 checks (6  |
| 27 | 0b74a2d | d2a3bce | 0b74a2d0c585482c869ae5d3236ed84f0aac8df2 | d2a3bce861f0774643291f03dc55e7ab401c3844 | chore: cross-FEAT integration check, no seam defects. npm test 388 pass 0 fail; verify-ass |
| 28 | 2f08e12 | f956d7e | 2f08e12a4d4ddbe404e0a7a8c7d0ad156e51cb85 | f956d7ec1b5dab91a8151eb8f28fde25055b60cc | docs: pre-register external benchmark protocol (AMENDMENT 4) before any measurement |
| 29 | 23109d3 | a6f2842 | 23109d3b0aee9046ebf23efbf56ebcf2a8937106 | a6f28426c6b5fc447dd69cc30144ea718846e7e0 | feat: external benchmark runner (single-run guard, both modes). Ran: --sanity on the 11 de |
| 30 | e4684b5 | 82ab4bf | e4684b548e69f11e6c3b2ec17f10966da2ef1d94 | 82ab4bfe00a66c96d373781164b2d3aaa69b9a17 | test: external benchmark results (single run 2026-12-02, rules-only and rules+model, brows |
| 31 | d6c208e | fd5629b | d6c208e3600059dd1f454daa0a857bb5c4b0ab3a | fd5629b3c3f49075f9bc86799cdfb62aa3fd3014 | fix: share pending embedding requests so Compare does not stall after a second document |
| 32 | 385f84f | e1f1a6c | 385f84f7db56240e12f2272f8e292d56b77b61d7 | e1f1a6c2c2dd17b584ef0e4fe409ecd7b0fdcecc | feat: bundled sample rental_renewal for the deadline and .ics screenshot; README G6 senten |
| 33 | cf289d7 | 8e8cbfb | cf289d7885f375529070430e77ce8ecd87e4a840 | 8e8cbfbe3b72619402a16231a2bc214a69659ebe | feat: rules-only by default, opt-in Deeper scan (model off until ticked) |
