// Shared vitest setup: every property test runs at least 200 cases (Requirement 83.2).
import fc from "fast-check";

fc.configureGlobal({ numRuns: 200 });
