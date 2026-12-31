import importlib
import pkgutil

import policy_engine


def test_every_module_can_be_imported() -> None:
    # Also gives the coverage gate every file to count, so untested code cannot go unnoticed.
    names = [
        module.name for module in pkgutil.walk_packages(policy_engine.__path__, "policy_engine.")
    ]

    assert "policy_engine.main" in names
    for name in names:
        # The names come from our own package, never from input.
        # nosemgrep: python.lang.security.audit.non-literal-import.non-literal-import
        importlib.import_module(name)
