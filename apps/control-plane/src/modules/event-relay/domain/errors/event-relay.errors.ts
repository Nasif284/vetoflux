import { DomainError, ErrorCodes } from "@vetoflux/errors";

export const EventRelayErrors = {
  batchSizeInvalid: () =>
    new DomainError(ErrorCodes.INTERNAL, "The batch size must be a whole number of at least 1."),

  eventNotPending: () =>
    new DomainError(ErrorCodes.CONFLICT, "The event was already marked as sent."),

  transactionTimedOut: () =>
    new DomainError(ErrorCodes.INTERNAL, "The database transaction did not end in time."),

  kafkaAccessDenied: () =>
    new DomainError(ErrorCodes.INTERNAL, "Kafka refuses this login or its rights."),

  brokerNotLocal: () =>
    new DomainError(
      ErrorCodes.INTERNAL,
      "Without TLS, Kafka may only name brokers on this machine.",
    ),
};
