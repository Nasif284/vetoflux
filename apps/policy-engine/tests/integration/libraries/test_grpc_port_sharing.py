"""S2 runs one gRPC server per process on one shared port (spec §4.10)."""

import asyncio
import multiprocessing
import os
from collections.abc import Iterator
from multiprocessing.connection import Connection

import grpc
import pytest


async def answer_pid(_request: bytes, _context: object) -> bytes:
    return str(os.getpid()).encode()


async def serve(port: int, ready: Connection) -> None:
    server = grpc.aio.server(options=[("grpc.so_reuseport", 1)])
    handler: grpc.RpcMethodHandler[bytes, bytes] = grpc.unary_unary_rpc_method_handler(answer_pid)
    server.add_generic_rpc_handlers(
        (grpc.method_handlers_generic_handler("test.Echo", {"Pid": handler}),)
    )
    bound = server.add_insecure_port(f"127.0.0.1:{port}")
    await server.start()
    ready.send(bound)
    await server.wait_for_termination()


def run_server(port: int, ready: Connection) -> None:
    asyncio.run(serve(port, ready))


@pytest.fixture
def shared_port() -> Iterator[int]:
    context = multiprocessing.get_context("spawn")
    processes = []
    port = 0
    try:
        for _ in range(2):
            receiver, sender = context.Pipe(duplex=False)
            process = context.Process(target=run_server, args=(port, sender), daemon=True)
            process.start()
            processes.append(process)
            assert receiver.poll(20), "the server did not start"
            port = receiver.recv()
        yield port
    finally:
        for process in processes:
            process.terminate()
            process.join(5)


def ask(port: int, calls: int) -> set[bytes]:
    # Without its own pool, a new channel would quietly reuse the old connection.
    options = [("grpc.use_local_subchannel_pool", 1)]
    with grpc.insecure_channel(f"127.0.0.1:{port}", options=options) as channel:
        call: grpc.UnaryUnaryMultiCallable[bytes, bytes] = channel.unary_unary("/test.Echo/Pid")
        return {call(b"", timeout=5) for _ in range(calls)}


def test_two_processes_share_a_port_and_a_connection_stays_with_one(shared_port: int) -> None:
    per_connection = [ask(shared_port, calls=5) for _ in range(40)]

    assert all(len(pids) == 1 for pids in per_connection)
    assert len(set.union(*per_connection)) == 2
