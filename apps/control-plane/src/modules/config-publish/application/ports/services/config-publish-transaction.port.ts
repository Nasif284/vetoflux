import type { BundleSourceRepository } from "../repositories/bundle-source.repository.port.ts";
import type { PublicationQueueRepository } from "../repositories/publication-queue.repository.port.ts";

export interface ConfigPublishRepositories {
  queue: PublicationQueueRepository;
  source: BundleSourceRepository;
}

export interface ConfigPublishTransaction {
  /** Every read sees one moment; a workspace claimed inside stays locked until the end. */
  run<T>(work: (repositories: ConfigPublishRepositories) => Promise<T>): Promise<T>;
}
