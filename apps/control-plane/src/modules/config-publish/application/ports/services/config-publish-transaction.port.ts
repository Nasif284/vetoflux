import type { IBundleSourceRepository } from "../repositories/bundle-source.repository.port.ts";
import type { IPublicationQueueRepository } from "../repositories/publication-queue.repository.port.ts";

export interface IConfigPublishRepositories {
  queue: IPublicationQueueRepository;
  source: IBundleSourceRepository;
}

export interface IConfigPublishTransaction {
  /** Every read sees one moment; a workspace claimed inside stays locked until the end. */
  run<T>(work: (repositories: IConfigPublishRepositories) => Promise<T>): Promise<T>;
}
