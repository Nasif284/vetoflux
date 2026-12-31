"""One worker process of S2: builds the adapters and serves gRPC on the shared port."""

import asyncio
import ctypes
import os
import signal
import sys
from multiprocessing import parent_process

import grpc
from grpc_health.v1 import health, health_pb2, health_pb2_grpc
from structlog.typing import FilteringBoundLogger

from policy_engine.adapters.inbound.grpc.policy_servicer import SERVICE, PolicyServicer
from policy_engine.adapters.outbound.config.policy_engine_config import PolicyEngineConfig
from policy_engine.adapters.outbound.config.tls_files import read_tls_files
from policy_engine.adapters.outbound.logging.crash_logs import route_crashes
from policy_engine.adapters.outbound.logging.json_logger import create_logger
from policy_engine.adapters.outbound.logging.library_logs import route_library_logs
from policy_engine.adapters.outbound.memory.in_memory_compiled_policy_repository import (
    InMemoryCompiledPolicyRepository,
)
from policy_engine.adapters.outbound.protobuf.protobuf_bundle_codec import ProtobufBundleCodec
from policy_engine.adapters.outbound.system.monotonic_stopwatch import MonotonicStopwatch
from policy_engine.application.use_cases.evaluate_call import EvaluateCallUseCase
from policy_engine.application.use_cases.scan_content import ScanContentUseCase
from policy_engine.application.use_cases.scan_tool_definition import ScanToolDefinitionUseCase
from policy_engine.application.use_cases.validate_policy import ValidatePolicyUseCase
from policy_engine.domain.services.cel_rule import CelRule
from policy_engine.domain.services.sql_guard import read_sql

BEAT_SECONDS = 0.1
# How long open calls may go on after a stop signal.
STOP_GRACE_SECONDS = 5.0
CLEAN_UP_SECONDS = 0.5
MAX_MESSAGE_BYTES = 4 * 1024 * 1024


def run_worker(config: PolicyEngineConfig, beats: ctypes.c_uint64) -> None:
    """Serves until SIGTERM. The parent watches `beats`, which grows while the loop is free."""
    logger = create_logger(level=config.log_level, stream=sys.stdout)
    route_library_logs(logger)
    route_crashes(logger)
    # Ctrl+C reaches every process of the terminal. Only the parent decides when to stop.
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    try:
        asyncio.run(_serve(config, logger, beats))
    except Exception as error:
        # Security: multiprocessing would print the error with its text.
        logger.error("worker_failed", worker=os.getpid(), error=type(error).__name__)
        sys.exit(1)


def build_servicer(logger: FilteringBoundLogger) -> PolicyServicer:
    codec = ProtobufBundleCodec()
    return PolicyServicer(
        evaluate_call=EvaluateCallUseCase(InMemoryCompiledPolicyRepository(), codec),
        validate_policy=ValidatePolicyUseCase(codec),
        scan_content=ScanContentUseCase(),
        scan_tool_definition=ScanToolDefinitionUseCase(),
        start_stopwatch=MonotonicStopwatch,
        logger=logger,
    )


async def _serve(
    config: PolicyEngineConfig, logger: FilteringBoundLogger, beats: ctypes.c_uint64
) -> None:
    stop = asyncio.Event()
    asyncio.get_running_loop().add_signal_handler(signal.SIGTERM, stop.set)
    _warm_up()
    server = grpc.aio.server(
        options=[
            ("grpc.so_reuseport", 1),
            ("grpc.max_receive_message_length", MAX_MESSAGE_BYTES),
        ]
    )
    server.add_generic_rpc_handlers((build_servicer(logger).handlers(),))
    health_servicer = health.aio.HealthServicer()
    await health_servicer.set(SERVICE, health_pb2.HealthCheckResponse.SERVING)
    health_pb2_grpc.add_HealthServicer_to_server(health_servicer, server)
    _open_port(server, config)
    await server.start()
    # Before the log line, or the parent could think that a worker which said this never served.
    beats.value += 1
    logger.info("worker_ready", worker=os.getpid(), port=config.port)
    await _beat_until_stopped(stop, beats)
    await health_servicer.enter_graceful_shutdown()
    await server.stop(STOP_GRACE_SECONDS)
    # gRPC prints a traceback when the loop closes before it has ended the last calls.
    ending = asyncio.all_tasks() - {asyncio.current_task()}
    if ending:
        await asyncio.wait(ending, timeout=CLEAN_UP_SECONDS)


def _warm_up() -> None:
    """The libraries set themselves up on first use, which must not eat a call's 40 ms."""
    CelRule.build("true")
    read_sql("SELECT 1")


def _open_port(server: grpc.aio.Server, config: PolicyEngineConfig) -> None:
    host = f"[{config.host}]" if ":" in config.host else config.host
    address = f"{host}:{config.port}"
    if config.tls is None:
        server.add_insecure_port(address)
        return
    # Read again at every start, so a restarted worker takes a renewed certificate.
    tls = read_tls_files(config.tls)
    credentials = grpc.ssl_server_credentials(
        [(tls.private_key, tls.certificate)],
        root_certificates=tls.client_ca,
        # Security: without this, a client without a certificate would be let in.
        require_client_auth=True,
    )
    server.add_secure_port(address, credentials)


async def _beat_until_stopped(stop: asyncio.Event, beats: ctypes.c_uint64) -> None:
    parent = parent_process()
    while not stop.is_set():
        # Without its parent nobody would ever stop this worker or replace it.
        if parent is not None and not parent.is_alive():
            return
        beats.value += 1
        await asyncio.sleep(BEAT_SECONDS)
