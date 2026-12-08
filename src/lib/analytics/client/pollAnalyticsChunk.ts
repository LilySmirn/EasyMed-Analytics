/**
 * Reusable client-side progressive loading for analytics chunk APIs.
 * Protects against infinite polling via stall / fingerprint / round caps.
 */

export type AnalyticsPollProgress = {
    datasetFingerprint: string;
    done: boolean;
    /** Monotonic readiness signal (contributions / units ready). */
    readyCount: number;
};

export type PollAnalyticsChunkOptions<TPayload> = {
    /** Perform one chunk request. */
    fetchChunk: () => Promise<TPayload>;
    /** Extract progress from a payload. */
    getProgress: (payload: TPayload) => AnalyticsPollProgress;
    /** Apply incremental results (e.g. merge metrics into UI state). */
    onChunk: (payload: TPayload) => void;
    /** Called when polling stops without done (stall / max rounds). */
    onGiveUp?: () => void;
    /** Abort check between rounds. */
    shouldCancel?: () => boolean;
    maxRounds?: number;
    maxStallRounds?: number;
    maxFingerprintResets?: number;
};

const DEFAULT_MAX_ROUNDS = 80;
const DEFAULT_MAX_STALL = 8;
const DEFAULT_MAX_FP_RESETS = 3;

/**
 * Poll a time-boxed analytics endpoint until done or guardrails trip.
 * Same safety model as /nosologies OUKR enrichment.
 */
export async function pollAnalyticsChunk<TPayload>(
    options: PollAnalyticsChunkOptions<TPayload>
): Promise<"done" | "cancelled" | "gave-up"> {
    const maxRounds = options.maxRounds ?? DEFAULT_MAX_ROUNDS;
    const maxStallRounds = options.maxStallRounds ?? DEFAULT_MAX_STALL;
    const maxFingerprintResets =
        options.maxFingerprintResets ?? DEFAULT_MAX_FP_RESETS;

    let fingerprint: string | null = null;
    let fingerprintResets = 0;
    let stallRounds = 0;
    let lastReady = -1;

    for (let round = 0; round < maxRounds; round += 1) {
        if (options.shouldCancel?.()) return "cancelled";

        try {
            const payload = await options.fetchChunk();
            if (options.shouldCancel?.()) return "cancelled";

            options.onChunk(payload);
            const progress = options.getProgress(payload);

            if (progress.done) return "done";

            if (fingerprint != null && progress.datasetFingerprint !== fingerprint) {
                fingerprintResets += 1;
                stallRounds = 0;
                lastReady = -1;
                if (fingerprintResets > maxFingerprintResets) {
                    options.onGiveUp?.();
                    return "gave-up";
                }
            }
            fingerprint = progress.datasetFingerprint;

            if (progress.readyCount > lastReady) {
                stallRounds = 0;
            } else {
                stallRounds += 1;
            }
            lastReady = progress.readyCount;

            if (stallRounds >= maxStallRounds) {
                options.onGiveUp?.();
                return "gave-up";
            }
        } catch {
            stallRounds += 1;
            if (stallRounds >= maxStallRounds) {
                options.onGiveUp?.();
                return "gave-up";
            }
        }
    }

    options.onGiveUp?.();
    return "gave-up";
}
