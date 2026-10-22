"""Prints the dependencies between the modules of the backend in Graphviz format.

    python manage.py module_graph | dot -Tpng -Gdpi=200 -o modules.png

Every arrow means that a source file of the first module imports the second one.
It uses the same analysis as ``core/test_architecture.py``.
"""
from django.core.management.base import BaseCommand

from core.architecture import BASE, MODULES, OBSERVERS, module_edges

GROUPS = [
    ("Observers", sorted(OBSERVERS), "#E6F4F4"),
    ("Core domain", ["inventory", "orders"], "#FFF3DC"),
    ("Base data", sorted(BASE), "#E8F0FA"),
    ("Shared kernel", ["common"], "#EEEEEE"),
]


class Command(BaseCommand):
    help = "Writes the module dependency graph as Graphviz DOT to stdout."

    def handle(self, *args, **options):
        lines = [
            "digraph modules {",
            '  graph [rankdir=TB, nodesep=0.5, ranksep=0.8, fontname="Helvetica"];',
            '  node [shape=box, style="rounded,filled", fontname="Helvetica", fontsize=13, margin="0.25,0.12"];',
            '  edge [color="#555555", arrowsize=0.8];',
        ]
        for title, members, colour in GROUPS:
            for module in members:
                lines.append(f'  "{module}" [fillcolor="{colour}"];')
            lines.append("  { rank=same; " + "; ".join(f'"{m}"' for m in members) + "; }")
        for source, target in sorted(module_edges()):
            # The shared kernel is used by everyone, so its arrows are drawn lighter.
            style = ' [color="#BBBBBB", style=dashed]' if target == "common" else ""
            lines.append(f'  "{source}" -> "{target}"{style};')
        lines.append("}")
        self.stdout.write("\n".join(lines))
