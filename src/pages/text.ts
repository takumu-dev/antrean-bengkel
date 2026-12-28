import type { JobStatus } from "../shared/job.ts";

/** All Indonesian text of the pages. */
export const text = {
  title: "Antrean",
  status: {
    waiting: "Menunggu",
    in_repair: "Dikerjakan",
  } satisfies Record<JobStatus, string>,
  changeTo: {
    waiting: "Kembalikan ke antrean",
    in_repair: "Mulai kerjakan",
  } satisfies Record<JobStatus, string>,
  notSaved: "Perubahan tidak tersimpan. Coba lagi.",
} as const;
