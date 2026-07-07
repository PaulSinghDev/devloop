/**
 * Process exit codes used across the devloop CLI. Kept in one place so the
 * orchestrator and tests share a single source of truth.
 */

/** The change shipped successfully (PR opened / loop completed). */
export const EXIT_SHIPPED = 0;

/** An unrecoverable error occurred (bad input, config, stubbed command, etc.). */
export const EXIT_HARD_ERROR = 1;

/** The loop escalated to a human and stopped without shipping. */
export const EXIT_ESCALATED = 2;
