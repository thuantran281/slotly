import { reportError } from "@/server/report-error";

export type BestEffortEmailJob = {
  source: string;
  run: () => Promise<void>;
};

/**
 * Runs notification emails concurrently and reports rejections without failing
 * the surrounding action. Reports carry only the booking id, never a customer
 * address or manage token.
 */
export async function runBestEffortEmails(
  jobs: BestEffortEmailJob[],
  bookingId: string,
): Promise<void> {
  const results = await Promise.allSettled(jobs.map((job) => job.run()));

  results.forEach((result, index) => {
    if (result.status === "rejected") {
      void reportError({
        source: jobs[index].source,
        error: result.reason,
        detail: `booking ${bookingId}`,
      });
    }
  });
}
