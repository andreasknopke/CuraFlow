/**
 * Serialises bulk ShiftEntry delete jobs.
 *
 * A single "clear week/month" click fires one batch of parallel DELETEs, which
 * is fast. The trouble starts when the user fires several batches back to back
 * (e.g. clearing week after week): the overlapping parallel batches collectively
 * exhaust the small tenant DB pool (connectionLimit 5) and surface as a
 * "too many requests" DB error.
 *
 * This queue keeps the fast intra-batch parallelism but ensures only ONE batch
 * is in flight at a time — a new job waits until the previous job has fully
 * settled. It is a coordination primitive (a mutex-like FIFO), not application
 * state, so a module-level tail is the correct place for it.
 */

let tail: Promise<void> = Promise.resolve();

/**
 * Run `job` after every previously enqueued job has settled, preserving FIFO
 * order. The returned promise settles with the job's own result; a rejecting
 * job does not break the queue — later jobs still run.
 */
export function enqueueBulkDelete<T>(job: () => Promise<T>): Promise<T> {
    const run = tail.then(job, job);
    // Keep the chain alive regardless of this job's outcome.
    tail = run.then(
        () => undefined,
        () => undefined,
    );
    return run;
}
