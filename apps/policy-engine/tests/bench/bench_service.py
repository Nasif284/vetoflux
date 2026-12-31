"""The latencies of spec §9. By hand: uv run python -m tests.bench.bench_service [part]"""

import asyncio
import json
import sys
import tempfile
import time
from collections import Counter
from collections.abc import Callable, Coroutine
from pathlib import Path

import grpc
from vetoflux.policy.v1 import policy_engine_pb2 as proto

from policy_engine.adapters.outbound.protobuf.protobuf_bundle_codec import ProtobufBundleCodec
from policy_engine.domain.entities.policy_definition import PolicyDefinition, RuleDefinition
from policy_engine.domain.enums.rule_action import RuleAction
from tests.builders.messages import (
    POLICY_VERSION_ID,
    WORKSPACE_ID,
    evaluate_request,
    metadata_for,
    scan_request,
    scan_tool_definition_request,
)
from tests.support.grpc_calls import SERVICE
from tests.support.service_process import service_process

type Results = list[tuple[float, str]]
type Arguments = dict[str, object]

SQL = (
    "WITH a AS (SELECT id, name FROM public.users WHERE created_at > '2026-01-01' AND status IN "
    "('a','b')) SELECT a.id, o.total FROM a JOIN orders o ON o.user_id = a.id WHERE o.total > 100"
)
# Just under 500 tokens.
LONG_SQL = " ".join(["SELECT", ", ".join(["a"] * 247), "FROM t"])
PROSE = "The customer wrote that order 48213 came late on 12 May and asked for help. "
ITEMS = ["item"] * 200
EMAILS = [f"p{number}@example.com" for number in range(250)]
SQL_RULE = 'has(args.query) && sql.statement(args.query) == "delete"'
MACRO_RULE = 'has(args.items) && args.items.exists(x, x == "none")'
HEAVY_RULE = " && ".join(f"args.a{number} == 1" for number in range(71))
# As many as fit into one bundle.
HEAVY_RULES = 190
ONE_WORKER_PARTS = ("single", "scan", "publish", "builds")
LOAD_SECONDS = 60
CALLS_PER_SECOND = 200


def usual_rule(number: int) -> str:
    return f'tool.name == "tool_{number}" && has(args.amount) && args.amount > {number}'


def policy(expressions: list[str], workspace_id: str = WORKSPACE_ID) -> bytes:
    rules = tuple(
        RuleDefinition(f"rule-{number}", number, expression, RuleAction.BLOCK, "", "", True)
        for number, expression in enumerate(expressions)
    )
    definition = PolicyDefinition(workspace_id, POLICY_VERSION_ID, 1, rules)
    return ProtobufBundleCodec().encode(definition)


USUAL_POLICY = policy([SQL_RULE, *map(usual_rule, range(19))])
LARGEST_POLICY = policy([SQL_RULE, *[MACRO_RULE] * 20, *map(usual_rule, range(479))])
USUAL_ARGUMENTS: Arguments = {"query": SQL, "note": PROSE * 23, "amount": 5}
SINGLE_CALLS: dict[str, tuple[bytes, Arguments, int]] = {
    "usual, 20 rules": (USUAL_POLICY, USUAL_ARGUMENTS, 1_000),
    "500 rules": (LARGEST_POLICY, USUAL_ARGUMENTS, 300),
    "64 KiB of text": (USUAL_POLICY, {"note": PROSE * 850}, 300),
    "500 SQL tokens": (USUAL_POLICY, {"query": LONG_SQL}, 300),
    "250 emails": (USUAL_POLICY, {"emails": EMAILS}, 300),
    "all of these together": (
        LARGEST_POLICY,
        {"query": LONG_SQL, "items": ITEMS, "emails": EMAILS, "note": PROSE * 740},
        300,
    ),
    "64 KiB of digits, hostile": (USUAL_POLICY, {"a": "4111-1111-" * 6_500}, 100),
    "wide digits, hostile": (USUAL_POLICY, {"a": "\uff14\uff11\uff11\uff11 " * 5_000}, 100),
}


def rows(kib: int, *, with_emails: int = 0) -> bytes:
    """A list as a database tool returns it. Only the first rows have an email."""
    note = "Asked for help with a late order."
    items = [
        {
            "id": 4821 + number,
            "name": "Ravi Kumar",
            "contact": f"ravi{number}@example.com" if number < with_emails else "none on file",
            "note": note,
        }
        for number in range(kib * 1024 // 105)
    ]
    return json.dumps({"rows": items}).encode()


def filled(unit: str, kib: int) -> str:
    return unit * (kib * 1024 // len(unit.encode()))


SCANS: dict[str, tuple[str | bytes, int]] = {
    "4 KiB of rows": (rows(4), 300),
    "60 KiB of rows": (rows(60), 200),
    "54 KiB of rows, 500 emails": (rows(52, with_emails=500), 200),
    "64 KiB of prose": (filled(PROSE, 64), 200),
    "64 KiB of prose with accents": (filled("é" + PROSE, 64), 200),
    "5,000 values": (json.dumps({"a": [7] * 4_990}).encode(), 200),
    "64 KiB of digits, hostile": (filled("4111-1111-", 64), 100),
    "64 KiB of phrases, hostile": (filled("ignore ", 64), 100),
}
PARAMETERS = {f"p{number}": {"type": "string", "description": PROSE} for number in range(10)}
TOOL_DEFINITIONS: dict[str, tuple[object, int]] = {
    "usual definition": ({"description": PROSE, "inputSchema": {"properties": PARAMETERS}}, 200),
    "4,900 texts": ({"enum": ["a"] * 4_900}, 20),
    "64 KiB of zero-width, hostile": ({"description": "a\u200b" * 16_000}, 20),
}


class Client:
    def __init__(self, port: int, *, connections: int = 1, timeout: float = 10) -> None:
        self._timeout = timeout
        # Without their own pools, the channels would share one connection and so one worker.
        options = [("grpc.use_local_subchannel_pool", 1)]
        self._channels = [
            grpc.aio.insecure_channel(f"127.0.0.1:{port}", options=options)
            for _ in range(connections)
        ]
        self._sent = 0

    async def send(
        self, bundle: bytes, arguments: Arguments, workspace_id: str = WORKSPACE_ID
    ) -> tuple[float, str]:
        message = evaluate_request(bundle=bundle, arguments=arguments, workspace_id=workspace_id)
        return await self.call("Evaluate", message)

    async def call(
        self,
        method: str,
        message: proto.EvaluateRequest | proto.ScanRequest | proto.ScanToolDefinitionRequest,
    ) -> tuple[float, str]:
        channel = self._channels[self._sent % len(self._channels)]
        self._sent += 1
        send: grpc.aio.UnaryUnaryMultiCallable[bytes, bytes] = channel.unary_unary(
            f"/{SERVICE}/{method}"
        )
        data = message.SerializeToString()
        started = time.perf_counter()
        try:
            await send(data, metadata=metadata_for(message), timeout=self._timeout)
            status = "OK"
        except grpc.aio.AioRpcError as error:
            status = error.code().name
        return (time.perf_counter() - started) * 1000, status

    async def until_ready(
        self, bundle: bytes, workspace_id: str = WORKSPACE_ID
    ) -> tuple[float, int]:
        """Milliseconds until the first answer, and the calls refused before it."""
        started = time.perf_counter()
        refused = 0
        while (await self.send(bundle, {}, workspace_id))[1] != "OK":
            refused += 1
            assert refused < 2_000, "the policy is never ready"
        return (time.perf_counter() - started) * 1000, refused

    async def close(self) -> None:
        for channel in self._channels:
            await channel.close()


def report(name: str, results: Results) -> None:
    times = sorted(milliseconds for milliseconds, _ in results)
    p50, p95, p99 = (times[int(len(times) * part)] for part in (0.5, 0.95, 0.99))
    print(
        f"{name:34} p50 {p50:6.1f}  p95 {p95:6.1f}  p99 {p99:6.1f}  max {times[-1]:6.1f} ms"
        f"  {dict(Counter(status for _, status in results))}",
        flush=True,
    )


async def one_after_the_other(client: Client) -> None:
    for name, (bundle, arguments, count) in SINGLE_CALLS.items():
        await client.until_ready(bundle)
        report(name, [await client.send(bundle, arguments) for _ in range(count)])


async def scans(client: Client) -> None:
    for name, (content, count) in SCANS.items():
        message = scan_request(content)
        report(name, [await client.call("Scan", message) for _ in range(count)])
    for name, (definition, count) in TOOL_DEFINITIONS.items():
        data = json.dumps(definition, ensure_ascii=False).encode()
        tool_message = scan_tool_definition_request(data)
        results = [await client.call("ScanToolDefinition", tool_message) for _ in range(count)]
        report(name, results)


async def after_a_publish(client: Client) -> None:
    policies = {
        "20 usual rules": [usual_rule(number) for number in range(20)],
        "500 usual rules": [usual_rule(number) for number in range(500)],
        f"{HEAVY_RULES} rules of 71 comparisons": [HEAVY_RULE] * HEAVY_RULES,
    }
    for name, expressions in policies.items():
        ready_ms, refused = await client.until_ready(policy(expressions))
        print(f"{name:34} ready after {ready_ms:7.0f} ms, {refused} calls refused", flush=True)


async def while_others_build(client: Client) -> None:
    await client.until_ready(USUAL_POLICY)
    cases = [
        ("one builds 500 usual rules", [usual_rule(1)] * 500, 1),
        ("20 build 500 usual rules", [usual_rule(1)] * 500, 20),
        ("20 build rules of 71 comparisons", [HEAVY_RULE] * HEAVY_RULES, 20),
    ]
    for case, (name, expressions, builds) in enumerate(cases):
        builders = []
        for number in range(builds):
            workspace_id = f"{case:08d}{WORKSPACE_ID[8:-2]}{number:02d}"
            bundle = policy(expressions, workspace_id)
            # Its own call is refused, but starts the build.
            await client.send(bundle, {}, workspace_id)
            builders.append((bundle, workspace_id))
        results: Results = []
        until = time.perf_counter() + 5
        while len(results) < 50 and time.perf_counter() < until:
            results.append(await client.send(USUAL_POLICY, USUAL_ARGUMENTS))
        report(name, results)
        if case < len(cases) - 1:
            for bundle, workspace_id in builders:
                await client.until_ready(bundle, workspace_id)


async def under_load(client: Client) -> None:
    for _ in range(200):
        await client.send(USUAL_POLICY, {})
    started = time.perf_counter()
    calls = []
    for number in range(CALLS_PER_SECOND * LOAD_SECONDS):
        # By the clock, so a slow answer does not slow the next calls down and hide itself.
        await asyncio.sleep(max(0.0, started + number / CALLS_PER_SECOND - time.perf_counter()))
        calls.append(asyncio.create_task(client.send(USUAL_POLICY, USUAL_ARGUMENTS)))
    report(f"{CALLS_PER_SECOND} calls per second, {LOAD_SECONDS} s", await asyncio.gather(*calls))


PARTS: dict[str, Callable[[Client], Coroutine[object, object, None]]] = {
    "single": one_after_the_other,
    "scan": scans,
    "publish": after_a_publish,
    "builds": while_others_build,
    "load": under_load,
}


async def run(name: str, port: int) -> None:
    # S1 waits 50 ms, and the load has to reach every worker.
    is_load = name not in ONE_WORKER_PARTS
    client = Client(port, connections=16, timeout=0.05) if is_load else Client(port)
    try:
        await PARTS[name](client)
    finally:
        await client.close()


def main() -> None:
    for name in sys.argv[1:] or PARTS:
        workers = 1 if name in ONE_WORKER_PARTS else 4
        with (
            tempfile.TemporaryDirectory() as folder,
            service_process(Path(folder), workers=workers) as service,
        ):
            service.wait_until_ready()
            asyncio.run(run(name, service.port))


if __name__ == "__main__":
    main()
