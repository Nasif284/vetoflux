import { compatibilityPartitioner, ProduceAcks } from "@platformatic/kafka";
import { describe, expect, it } from "vitest";
import { anOutboxRelayConfig } from "../../../../../../test/builders/outbox-relay-config.builder.ts";
import { kafkaClientOptions } from "./kafka-client-options.ts";

const secured = anOutboxRelayConfig().with({
  KAFKA_BROKERS: "b-1.kafka.example.internal:9096,b-2.kafka.example.internal:9097",
  KAFKA_SECURITY: "sasl_ssl",
  KAFKA_SASL_USERNAME: "made-up-relay-user",
  KAFKA_SASL_PASSWORD: "made-up-relay-password",
});

describe("kafkaClientOptions", () => {
  it("client options always have acks all, idempotence, certificate checks and no topic auto-create", () => {
    const sasl = kafkaClientOptions(secured.build());
    const local = kafkaClientOptions(anOutboxRelayConfig().build());

    for (const options of [sasl, local]) {
      expect(options).toMatchObject({
        clientId: "control-plane-outbox-relay",
        acks: ProduceAcks.ALL,
        idempotent: true,
        compression: "zstd",
        autocreateTopics: false,
      });
      expect(options.partitioner).toBe(compatibilityPartitioner);
    }
    expect(sasl.tls).toEqual({ rejectUnauthorized: true, minVersion: "TLSv1.2" });
  });

  it("has no tls and no sasl for plaintext", () => {
    const options = kafkaClientOptions(anOutboxRelayConfig().build());

    expect(options).not.toHaveProperty("tls");
    expect(options).not.toHaveProperty("sasl");
    expect(options.bootstrapBrokers).toEqual([{ host: "localhost", port: 9092 }]);
  });

  it("passes the brokers and the SCRAM-SHA-512 login for sasl_ssl", () => {
    const options = kafkaClientOptions(secured.build());

    expect(options.bootstrapBrokers).toEqual([
      { host: "b-1.kafka.example.internal", port: 9096 },
      { host: "b-2.kafka.example.internal", port: 9097 },
    ]);
    expect(options.sasl).toEqual({
      mechanism: "SCRAM-SHA-512",
      username: "made-up-relay-user",
      password: "made-up-relay-password",
    });
  });

  it("takes the send timeout from KAFKA_DELIVERY_TIMEOUT_MS", () => {
    const config = anOutboxRelayConfig().with({ KAFKA_DELIVERY_TIMEOUT_MS: "7000" }).build();

    expect(kafkaClientOptions(config).sendTimeout).toBe(7_000);
    expect(kafkaClientOptions(anOutboxRelayConfig().build()).sendTimeout).toBe(5_000);
  });

  // With idempotence on, 0, 1 or a missing value silently means "retry for ever".
  it("retries twice, 200 ms apart, so both fit in the shortest send timeout", () => {
    const config = anOutboxRelayConfig().with({ KAFKA_DELIVERY_TIMEOUT_MS: "1000" }).build();

    const options = kafkaClientOptions(config);

    expect(options.retries).toBe(2);
    expect(options.retryDelay).toBe(200);
  });
});
