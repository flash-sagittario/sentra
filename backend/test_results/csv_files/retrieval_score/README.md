# Retrieval score: pypdf vs new parser (PyMuPDF4LLM + pdfplumber)

Retrieval only, Model C (RLS), top 5 chunks. Answer generation is not tested.

## Result files

| Folder | File | Questions |
|---|---|---|
| pypdf | baseline_results_20261223_173621.csv | 30 |
| pypdf | hard_results_20261223_174241.csv | 15 harder |
| parser | baseline_results_20261223_183543.csv | 30 |
| parser | hard_results_20261223_183721.csv | 15 harder |

## Scores (all 45 questions)

| Measure | pypdf | parser |
|---|---|---|
| Ranked 1st | 34/45 (75.6%) | 41/45 (91.1%) |
| Hit rate@5 | 44/45 | 45/45 |
| MRR@5 | 0.848 | 0.956 |
| Employee leaks | 0 | 0 |

Ranked 1st by set: 30 questions went from 23 to 26, and the 15 harder ones from 11 to 15.
Q04 and Q17 moved from 1st to 2nd.

## Notes

- The pypdf run cannot be repeated on the live tables, because they now hold the new chunks.
  The pypdf result files are the record of that run.
- The eval scripts do not choose a parser. They search whatever is in Supabase at the time.
- The scripts in `test_scripts/retrieval_score/` are copies kept as a record. To run one, use the
  original in `test_scripts/`.
