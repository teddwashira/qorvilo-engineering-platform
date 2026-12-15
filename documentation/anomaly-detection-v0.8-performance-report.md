# QORVILO Anomaly Detection v0.8 — Performance Benchmark Report

**Project:** QORVILO AI Personal Finance Platform  
**Version:** 0.8  
**Test date:** 25 November 2026  
**Test type:** JavaScript performance benchmark  
**Status:** Completed

## 1. Objective

The purpose of this experiment was to measure the execution performance of QORVILO's anomaly detection engine under increasing transaction volumes.

The benchmark tested four dataset sizes to identify potential performance bottlenecks and establish a baseline for future optimisation.

## 2. Testing methodology

The benchmark executed the actual `analyzeFinancialAnomalies()` JavaScript function extracted from the application's `public/app.js` file.

Synthetic transaction datasets were generated containing:

- 100 transactions
- 1,000 transactions
- 5,000 transactions
- 10,000 transactions

Each dataset was processed after one warm-up execution.

The number of measured repetitions varied by dataset size:

| Dataset size | Measured repetitions |
|---:|---:|
| 100 | 10 |
| 1,000 | 5 |
| 5,000 | 2 |
| 10,000 | 1 |

Execution time was measured using Node.js performance timing utilities.

## 3. Benchmark results

| Transactions | Average (ms) | Minimum (ms) | Maximum (ms) |
|---:|---:|---:|---:|
| 100 | 0.4864 | 0.3649 | 0.7783 |
| 1,000 | 22.4361 | 21.0985 | 23.8174 |
| 5,000 | 511.7131 | 507.9083 | 515.5178 |
| 10,000 | 2,065.2123 | 2,065.2123 | 2,065.2123 |

**Important:** The 10,000-transaction result represents one measured execution, not an average across multiple independent measurements.

## 4. Performance analysis

The benchmark showed that execution time increased substantially as transaction volume increased.

At 100 transactions, the engine completed detection in approximately 0.49 milliseconds.

At 10,000 transactions, execution took approximately 2,065 milliseconds, or 2.07 seconds.

This indicates that the current implementation may have significant scaling limitations.

Repeated historical comparisons and transaction filtering are potential sources of computational overhead.

The results suggest approximately quadratic growth over the larger dataset sizes. This is an observation from the benchmark, not a formal proof of algorithmic complexity.

## 5. Identified limitations

1. The benchmark uses synthetic rather than real financial transaction data.
2. The benchmark measures the JavaScript detection function in Node.js, not the complete browser application.
3. The 10,000-transaction measurement has only one measured repetition.
4. Hardware specifications and Node.js version were not recorded.
5. Results may vary between machines and software environments.
6. The benchmark does not measure memory consumption.

## 6. Proposed optimisation work

The next development phase will investigate:

- Reducing repeated searches through transaction history.
- Improving category and date grouping.
- Reducing unnecessary array filtering and sorting.
- Improving duplicate transaction lookup efficiency.
- Preserving the existing anomaly detection rules and risk scoring behaviour.

## 7. Conclusion

QORVILO v0.8 successfully established an initial performance baseline for the JavaScript anomaly detection engine.

The results demonstrate that the engine can process 10,000 synthetic transactions, but its execution time increases substantially at larger dataset sizes.

These findings provide a measurable starting point for the next engineering milestone: QORVILO v0.9 anomaly detection optimisation.

All measurements are experimental results from synthetic test data and should not be interpreted as production performance guarantees.