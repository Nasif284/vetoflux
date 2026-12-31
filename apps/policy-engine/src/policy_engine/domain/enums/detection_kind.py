from enum import StrEnum


class DetectionKind(StrEnum):
    EMAIL = "email"
    PHONE = "phone"
    CARD = "card"
    IN_PAN = "in_pan"
    IN_AADHAAR = "in_aadhaar"
    IBAN = "iban"
    SECRET = "secret"  # noqa: S105
    # A signal for the caller, not something to mask.
    INJECTION_PHRASE = "injection_phrase"


class DetectionTarget(StrEnum):
    STRING = "string"
    NUMBER = "number"
    OBJECT_KEY = "object_key"
