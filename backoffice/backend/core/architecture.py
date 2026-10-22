"""Shared helpers to read the dependencies between the modules of the backend.

Used by the architecture tests and by ``manage.py module_graph``, so the rules that
fail the build and the diagram in the documentation come from the same analysis.
"""
import ast
from collections.abc import Callable, Iterator
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

BASE = {"accounts", "catalog", "warehouses"}
CORE_DOMAIN = BASE | {"inventory", "orders"}
OBSERVERS = {"alerts", "integrations", "audit"}
MODULES = CORE_DOMAIN | OBSERVERS | {"common"}


def sources() -> Iterator[tuple[str, Path]]:
    """Production source files of every module. Migrations and tests are left out."""
    for module in sorted(MODULES):
        for path in sorted((ROOT / module).rglob("*.py")):
            if "migrations" in path.parts or "tests" in path.parts or path.name in ("tests.py", "testing.py"):
                continue
            yield module, path


def imports(path: Path) -> Iterator[str]:
    """Yields the dotted names imported by the file."""
    for node in ast.walk(ast.parse(path.read_text())):
        if isinstance(node, ast.Import):
            for alias in node.names:
                yield alias.name
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            yield node.module


def root(name: str) -> str:
    """First part of a dotted import name, which is the module for the imports of the project."""
    return name.split(".")[0]


def violations(rule: Callable[[str, Path, str], bool]) -> list[str]:
    found = []
    for module, path in sources():
        for name in imports(path):
            if rule(module, path, name):
                found.append(f"{path.relative_to(ROOT)} imports {name}")
    return found


def module_edges() -> set[tuple[str, str]]:
    """Pairs (module, other module) such that some file of the first imports the second."""
    return {
        (module, root(name))
        for module, path in sources()
        for name in imports(path)
        if root(name) in MODULES and root(name) != module
    }
