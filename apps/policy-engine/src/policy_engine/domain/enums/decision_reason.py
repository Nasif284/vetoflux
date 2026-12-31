from enum import StrEnum


class DecisionReason(StrEnum):
    NO_RULE_MATCHED = "no_rule_matched"
    RULE = "rule"
    TAINTED_SEND = "tainted_send"
    RULE_FAILED = "rule_failed"
