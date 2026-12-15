// pnpm test:coverage: như pnpm test, kèm bảng coverage của src/ (node --experimental-test-coverage).
process.env.TEST_COVERAGE = "1";
await import("./test.mjs");
