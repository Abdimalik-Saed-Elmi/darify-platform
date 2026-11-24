export type JobRunSummary = {
  jobName: string;
  startedAt: string;
  finishedAt: string;
  companiesProcessed: number;
  itemsAffected: number;
  errors: string[];
};
