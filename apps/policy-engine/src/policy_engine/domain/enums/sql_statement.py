from enum import StrEnum


class SqlStatement(StrEnum):
    # From the most to the least dangerous: when two readings differ, the first one counts.
    DROP = "drop"
    TRUNCATE = "truncate"
    ALTER = "alter"
    DELETE = "delete"
    UPDATE = "update"
    MERGE = "merge"
    INSERT = "insert"
    CREATE = "create"
    SELECT = "select"
