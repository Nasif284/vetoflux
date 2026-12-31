from enum import StrEnum


class RuleProblemCode(StrEnum):
    SYNTAX = "syntax"
    UNKNOWN_FIELD = "unknown_field"
    UNKNOWN_FUNCTION = "unknown_function"
    NOT_BOOLEAN = "not_boolean"
    TOO_COMPLEX = "too_complex"
    DUPLICATE_KEY = "duplicate_key"
    INVALID_RULE = "invalid_rule"
    BUNDLE_TOO_LARGE = "bundle_too_large"
    # The last three are warnings: the rule still builds.
    UNGUARDED_ARGUMENT = "unguarded_argument"
    ALLOW_HAS_NO_EFFECT = "allow_has_no_effect"
    IMPOSSIBLE_VALUE = "impossible_value"
