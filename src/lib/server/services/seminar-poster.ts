import { AppError } from "$lib/server/core/errors";
import { removeStaged } from "$lib/server/data/storage";
import { forgetUnreferencedAssets } from "./asset-cleanup";
import { promoteSeminarPoster } from "./uploads";

/**
 * Promotes a staged seminar poster while keeping the staged copy retryable
 * until the DB save commits. On definite rejection, removes the newly promoted
 * asset so failed writes neither break retry nor leave orphaned assets.
 */
export async function withPromotedSeminarPoster<T>(
  pendingKey: string,
  save: (posterKey: string) => Promise<T>,
): Promise<T> {
  const posterKey = await promoteSeminarPoster(pendingKey, {
    preserveStaging: true,
  });
  let result: T;
  try {
    result = await save(posterKey);
  } catch (error) {
    if (
      posterKey &&
      error instanceof AppError &&
      [
        "NOT_FOUND",
        "FORBIDDEN",
        "CONFLICT",
        "VALIDATION_FAILED",
        "WRITE_CONFLICT",
      ].includes(error.code)
    ) {
      await forgetUnreferencedAssets([posterKey]);
    }
    throw error;
  }
  if (posterKey) {
    try {
      await removeStaged([pendingKey.trim()]);
    } catch (error) {
      console.error("[uploads] staged poster cleanup failed:", error);
    }
  }
  return result;
}
