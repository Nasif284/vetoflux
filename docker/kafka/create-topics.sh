#!/bin/sh
# Local dev only: creates the topics the S4 outbox relay sends to (docs/specs/s4-outbox-relay.md
# §3.8). In AWS, Terraform creates them. Safe to run again: an existing topic stays as it is.
# Runs inside the Kafka container: the broker advertises localhost, which only works there and on
# the host.
set -eu

for topic in vf.config-changes.v1 vf.tool-changes.v1; do
  /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 \
    --create --if-not-exists --topic "$topic" --partitions 3 --replication-factor 1 \
    --config cleanup.policy=delete \
    --config retention.ms=2592000000 \
    --config max.message.bytes=1048576
done
