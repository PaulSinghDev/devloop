/** A summary of the diff between a base ref and HEAD. */
export interface DiffSummary {
  /** The full unified diff text (`git diff <base>...HEAD`). */
  diffText: string;
  /** Paths of files changed relative to the base. */
  changedFiles: string[];
  /** Total lines added across all files. */
  insertions: number;
  /** Total lines removed across all files. */
  deletions: number;
  /** Convenience total: `insertions + deletions`. */
  totalLines: number;
}

/** The fields required to open a pull request. */
export interface PullRequestInput {
  title: string;
  body: string;
  base: string;
}
