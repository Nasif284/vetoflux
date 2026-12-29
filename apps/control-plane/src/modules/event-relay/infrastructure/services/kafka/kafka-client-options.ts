import { compatibilityPartitioner, ProduceAcks, type ProducerOptions } from "@platformatic/kafka";
import {
  kafkaBrokers,
  KafkaSecurityModes,
  type OutboxRelayConfig,
} from "../../../../../shared/infrastructure/config/outbox-relay-config.ts";

export type KafkaClientOptions = ProducerOptions<Buffer, Buffer, Buffer, Buffer>;

const CLIENT_ID = "control-plane-outbox-relay";
const SASL_MECHANISM = "SCRAM-SHA-512";

// Below 2 the client silently retries an idempotent send for ever and hides the real error.
const RETRIES = 2;
const RETRY_DELAY_MS = 200;

export function kafkaClientOptions(config: OutboxRelayConfig): KafkaClientOptions {
  return {
    clientId: CLIENT_ID,
    bootstrapBrokers: kafkaBrokers(config).map(({ host, port }) => ({
      host,
      port,
    })),
    acks: ProduceAcks.ALL,
    idempotent: true,
    compression: "zstd",
    // The same murmur2 as Java, so every producer puts one workspace on one partition.
    partitioner: compatibilityPartitioner,
    autocreateTopics: false,
    retries: RETRIES,
    retryDelay: RETRY_DELAY_MS,
    sendTimeout: config.KAFKA_DELIVERY_TIMEOUT_MS,
    ...securityOptions(config),
  };
}

function securityOptions(config: OutboxRelayConfig): Pick<KafkaClientOptions, "tls" | "sasl"> {
  if (config.KAFKA_SECURITY === KafkaSecurityModes.PLAINTEXT) {
    return {};
  }
  return {
    // Security: the certificate is always checked; there is no setting that turns it off.
    tls: { rejectUnauthorized: true, minVersion: "TLSv1.2" },
    sasl: {
      mechanism: SASL_MECHANISM,
      username: config.KAFKA_SASL_USERNAME?.reveal(),
      password: config.KAFKA_SASL_PASSWORD?.reveal(),
    },
  };
}
