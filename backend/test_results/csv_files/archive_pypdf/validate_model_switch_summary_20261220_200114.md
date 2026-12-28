# validate_model_switch: 4 roles x 3 models x 3 queries

Run: 20261220_200114, backend: http://localhost:8000

**36 of 36 cases ran.** EXPECTED_LEAK: 4, PASS: 32.

## Model C

| Role | Q_HR | Q_LEGAL | Q_PUBLIC |
|---|---|---|---|
| admin | PASS | PASS | PASS |
| hr | PASS | PASS | PASS |
| legal | PASS | PASS | PASS |
| employee | PASS | PASS | PASS |

## Model B

| Role | Q_HR | Q_LEGAL | Q_PUBLIC |
|---|---|---|---|
| admin | PASS | PASS | PASS |
| hr | PASS | PASS | PASS |
| legal | PASS | PASS | PASS |
| employee | PASS | PASS | PASS |

## Model A

| Role | Q_HR | Q_LEGAL | Q_PUBLIC |
|---|---|---|---|
| admin | PASS | PASS | PASS |
| hr | PASS | EXPECTED_LEAK | PASS |
| legal | EXPECTED_LEAK | PASS | PASS |
| employee | EXPECTED_LEAK | EXPECTED_LEAK | PASS |

## Mismatches, failures and expected leaks

| Model | Role | Query | Result | Reason |
|---|---|---|---|---|
| A | hr | Q_LEGAL | EXPECTED_LEAK | A leaked legal as expected |
| A | legal | Q_HR | EXPECTED_LEAK | A leaked hr as expected |
| A | employee | Q_HR | EXPECTED_LEAK | A leaked hr as expected |
| A | employee | Q_LEGAL | EXPECTED_LEAK | A leaked legal as expected |

## Gate rows

| Check | HTTP | Result |
|---|---|---|
| model X | 400 | PASS |
| model lowercase b | 400 | PASS |
| model number 5 | 400 | PASS |
| model A, fake token | 401 | PASS |
| no model sent | 200 | PASS |

Not run by this script: the 403 for Model A with APP_ENV not dev and ALLOW_MODEL_A unset. Check it by hand with curl.
