from policy_engine.domain.errors.domain_error import DomainError, ErrorCode


class PolicyEngineErrors:
    # Security: no factory takes a value, so no message can quote the caller's input.

    @staticmethod
    def validation_failed() -> DomainError:
        return DomainError(ErrorCode.VALIDATION_FAILED, "The request is not valid.")

    @staticmethod
    def too_many_rules() -> DomainError:
        return DomainError(ErrorCode.TOO_MANY_RULES, "The policy has too many rules.")

    @staticmethod
    def payload_too_large() -> DomainError:
        return DomainError(ErrorCode.PAYLOAD_TOO_LARGE, "The request is over a size limit.")

    @staticmethod
    def policy_version_unknown() -> DomainError:
        return DomainError(ErrorCode.POLICY_VERSION_UNKNOWN, "The policy bundle is not loaded.")

    @staticmethod
    def time_budget_used_up() -> DomainError:
        return DomainError(ErrorCode.DEPENDENCY_UNAVAILABLE, "The time budget is used up.")
