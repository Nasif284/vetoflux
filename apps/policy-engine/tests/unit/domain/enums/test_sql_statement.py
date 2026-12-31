from policy_engine.domain.enums.sql_statement import SqlStatement

# Security: the order is the ranking that picks the stricter of two answers.
MOST_DANGEROUS_FIRST = [
    "drop",
    "truncate",
    "alter",
    "delete",
    "update",
    "merge",
    "insert",
    "create",
    "select",
]


def test_lists_the_statements_from_the_most_dangerous_to_the_least() -> None:
    assert [member.value for member in SqlStatement] == MOST_DANGEROUS_FIRST


def test_every_value_is_the_member_name_in_lower_case() -> None:
    for name, member in SqlStatement.__members__.items():
        assert member.value == name.lower()
