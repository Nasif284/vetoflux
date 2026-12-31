"""Blocking gRPC calls to the running service."""

import grpc
from grpc_health.v1 import health_pb2
from vetoflux.policy.v1 import policy_engine_pb2 as proto

from tests.builders.messages import metadata_for

SERVICE = "vetoflux.policy.v1.PolicyEngine"
HEALTH_CHECK = "/grpc.health.v1.Health/Check"
HEALTH_WATCH = "/grpc.health.v1.Health/Watch"


def open_channel(port: int, credentials: grpc.ChannelCredentials | None = None) -> grpc.Channel:
    # Without its own pool, a new channel would quietly reuse the old connection.
    options = [("grpc.use_local_subchannel_pool", 1)]
    if credentials is None:
        return grpc.insecure_channel(f"127.0.0.1:{port}", options=options)
    return grpc.secure_channel(f"127.0.0.1:{port}", credentials, options=options)


def unary(channel: grpc.Channel, path: str) -> "grpc.UnaryUnaryMultiCallable[bytes, bytes]":
    return channel.unary_unary(path)


def health_status(channel: grpc.Channel, service: str = "", timeout: float = 5) -> int:
    request = health_pb2.HealthCheckRequest(service=service).SerializeToString()
    answer = unary(channel, HEALTH_CHECK)(request, timeout=timeout)
    return health_pb2.HealthCheckResponse.FromString(answer).status


def health_code(
    port: int, credentials: grpc.ChannelCredentials | None = None, timeout: float = 5
) -> grpc.StatusCode:
    """The status of one health check on a connection of its own."""
    with open_channel(port, credentials) as channel:
        try:
            health_status(channel, timeout=timeout)
        except grpc.RpcError as error:
            return error.code()
    return grpc.StatusCode.OK


def validate(
    channel: grpc.Channel, message: proto.ValidatePolicyRequest
) -> proto.ValidatePolicyResponse:
    answer = unary(channel, f"/{SERVICE}/ValidatePolicy")(
        message.SerializeToString(), metadata=metadata_for(message), timeout=10
    )
    return proto.ValidatePolicyResponse.FromString(answer)


def evaluate(channel: grpc.Channel, message: proto.EvaluateRequest) -> proto.EvaluateResponse:
    answer = unary(channel, f"/{SERVICE}/Evaluate")(
        message.SerializeToString(), metadata=metadata_for(message), timeout=10
    )
    return proto.EvaluateResponse.FromString(answer)
