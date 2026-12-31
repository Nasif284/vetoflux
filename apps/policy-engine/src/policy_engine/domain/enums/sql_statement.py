from enum import StrEnum


class SqlStatement(StrEnum):
    DROP = "drop"
    TRUNCATE = "truncate"
    ALTER = "alter"
    DELETE = "delete"
    UPDATE = "update"
    MERGE = "merge"
    INSERT = "insert"
    CREATE = "create"
    SELECT = "select"
