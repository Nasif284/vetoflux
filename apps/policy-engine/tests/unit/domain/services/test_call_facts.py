from dataclasses import replace

import pytest

from policy_engine.domain.entities.tool_call import ToolCall
from policy_engine.domain.enums.agent_environment import AgentEnvironment
from policy_engine.domain.services.call_facts import build_facts
from policy_engine.domain.services.cel_fields import FIELDS, CallFacts
from policy_engine.domain.services.cel_rule import CelRule
from policy_engine.domain.services.masking import mask_arguments
from policy_engine.domain.services.sql_guard import SqlGuard
from policy_engine.domain.value_objects.json_document import JsonValue
from policy_engine.domain.value_objects.masked_text import MaskedText
from tests.builders.call import NO_LABELS, tool_call

LABELS = ["reads_private", "reads_untrusted", "sends_external", "writes_data", "can_receive_pii"]


def facts_of(call: ToolCall, arguments: dict[str, JsonValue] | None = None) -> CallFacts:
    return build_facts(call, mask_arguments(arguments or {}))


def test_gives_every_field_of_a_call() -> None:
    call = tool_call(
        tool_name="stripe_refund",
        upstream_name="stripe",
        agent_name="billing-bot",
        environment=AgentEnvironment.PRODUCTION,
        session_id="s-9",
    )

    facts = facts_of(call, {"amount": 5})

    assert facts == {
        "agent": {"name": "billing-bot", "environment": "production"},
        "call": {"kind": "tool"},
        "tool": {"name": "stripe_refund", "upstream": "stripe", **dict.fromkeys(LABELS, False)},
        "session": {"id": "s-9", "read_private": False, "read_untrusted": False},
        "pii": {"found": False, "kinds": []},
        "model": {"provider": "", "name": ""},
        "cost": {"estimate_usd": 0.0},
        "args": {"amount": 5},
    }
    assert facts.keys() == FIELDS.keys() | {"args"}
    for root, fields in FIELDS.items():
        assert facts[root].keys() == fields.keys()
        for name, kind in fields.items():
            assert isinstance(facts[root][name], kind), f"{root}.{name}"


@pytest.mark.parametrize("label", LABELS)
def test_takes_each_label_from_its_own_place(label: str) -> None:
    call = tool_call(labels=replace(NO_LABELS, **{label: True}))

    tool = facts_of(call)["tool"]

    assert {name: tool[name] for name in LABELS} == {name: name == label for name in LABELS}


@pytest.mark.parametrize("flag", ["read_private", "read_untrusted"])
def test_takes_each_session_flag_from_its_own_place(flag: str) -> None:
    call = tool_call(read_private=flag == "read_private", read_untrusted=flag == "read_untrusted")

    session = facts_of(call)["session"]

    assert session["read_private"] is (flag == "read_private")
    assert session["read_untrusted"] is (flag == "read_untrusted")


@pytest.mark.parametrize("environment", list(AgentEnvironment))
def test_a_rule_can_compare_the_environment_as_text(environment: AgentEnvironment) -> None:
    rule = CelRule.build(f'agent.environment == "{environment.value}"')

    assert rule.is_match(facts_of(tool_call(environment=environment)), SqlGuard())


def test_gives_the_kinds_of_pii_as_sorted_names_and_the_masked_arguments() -> None:
    arguments: dict[str, JsonValue] = {
        "to": "a@example.com",
        "phone": "+14155552671",
        "card": "4111 1111 1111 1111",
        "again": "b@example.com",
        "sent_back": "[IBAN_1]",
    }

    facts = facts_of(tool_call(), arguments)

    assert facts["pii"] == {"found": True, "kinds": ["CARD", "EMAIL", "IBAN", "PHONE"]}
    assert facts["args"]["to"] == "[EMAIL_1]"
    # The original stays with the masked text, for the sql functions only.
    assert isinstance(facts["args"]["to"], MaskedText)
