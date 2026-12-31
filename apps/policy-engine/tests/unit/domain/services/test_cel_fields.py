from policy_engine.domain.services.cel_fields import FIELDS


def test_the_fields_are_those_of_the_api_document_and_args_is_not_listed() -> None:
    assert FIELDS == {
        "agent": {"name": str, "environment": str},
        "call": {"kind": str},
        "tool": {
            "name": str,
            "upstream": str,
            "reads_private": bool,
            "reads_untrusted": bool,
            "sends_external": bool,
            "writes_data": bool,
            "can_receive_pii": bool,
        },
        "session": {"id": str, "read_private": bool, "read_untrusted": bool},
        "pii": {"found": bool, "kinds": list},
        "model": {"provider": str, "name": str},
        "cost": {"estimate_usd": float},
    }
