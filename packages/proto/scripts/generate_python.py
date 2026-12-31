"""Generates the Python code of every .proto file into gen/python.

From packages/proto:
    uv sync --locked --no-install-project
    uv run --no-sync python scripts/generate_python.py
"""

import shutil
import sys
from pathlib import Path

import grpc_tools
from grpc_tools import protoc

PACKAGE_DIR = Path(__file__).resolve().parent.parent
PROTO_DIR = PACKAGE_DIR / "proto"
OUTPUT_DIR = PACKAGE_DIR / "gen" / "python"
# google/protobuf/timestamp.proto and the other standard types.
STANDARD_PROTO_DIR = Path(grpc_tools.__file__).parent / "_proto"


def main() -> int:
    # Empty the output folder first, so code from a deleted .proto cannot linger.
    shutil.rmtree(OUTPUT_DIR, ignore_errors=True)
    OUTPUT_DIR.mkdir(parents=True)
    protos = sorted(str(path.relative_to(PROTO_DIR)) for path in PROTO_DIR.rglob("*.proto"))
    status: int = protoc.main(
        [
            "protoc",
            f"--proto_path={PROTO_DIR}",
            f"--proto_path={STANDARD_PROTO_DIR}",
            f"--python_out={OUTPUT_DIR}",
            f"--pyi_out={OUTPUT_DIR}",
            f"--grpc_python_out={OUTPUT_DIR}",
            *protos,
        ]
    )
    if status == 0:
        # Tells mypy to use the generated types.
        (OUTPUT_DIR / "vetoflux" / "py.typed").touch()
    return status


if __name__ == "__main__":
    sys.exit(main())
