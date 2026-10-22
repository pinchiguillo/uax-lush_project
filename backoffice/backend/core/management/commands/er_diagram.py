"""Prints the entity relationship diagram of the domain tables in Graphviz format.

    python manage.py er_diagram | dot -Tpng -Gdpi=200 -o er.png
    python manage.py er_diagram --full | dot -Tpng -Gdpi=200 -o er_full.png

The diagram is built from the models, so it cannot drift from the code. By default each table shows only
its keys (PK, FK, UQ), which keeps the picture readable on one page. With --full every column is drawn.
Column types are not drawn: they are listed in the schema tables of the documentation.
"""
from django.apps import apps
from django.core.management.base import BaseCommand

APPS = ["catalog", "warehouses", "inventory", "orders", "integrations", "alerts", "audit"]
COLOURS = {
    "catalog": "#E8F0FA", "warehouses": "#EAF5EA", "inventory": "#FFF3DC", "orders": "#F6E8F6",
    "integrations": "#E6F4F4", "alerts": "#FBE9E7", "audit": "#EEEEEE",
}
# Many tables point at the user (actor of a change). Drawing all those lines would hide the rest.
SKIP_EDGES_TO = {"accounts_user"}
# Hint for the layout: tables on the same line. Anything not listed is placed by Graphviz.
RANKS = [
    ["catalog_category", "catalog_supplier", "warehouses_warehouse", "integrations_channelconnection",
     "integrations_outboxevent", "audit_audithead"],
    ["catalog_product", "warehouses_zone", "alerts_alert", "audit_auditlog", "orders_order"],
    ["catalog_lot", "warehouses_location", "orders_orderline", "inventory_stockpolicy"],
    ["inventory_stockitem", "inventory_stockmovement"],
]


class Command(BaseCommand):
    help = "Writes the ER diagram as Graphviz DOT to stdout."

    def add_arguments(self, parser):
        parser.add_argument("--full", action="store_true", help="draw every column, not only the keys")

    def handle(self, *args, full=False, **options):
        lines = [
            "digraph er {",
            '  graph [rankdir=TB, nodesep=0.2, ranksep=0.6, fontname="Helvetica"];',
            '  node [shape=plain, fontname="Helvetica", fontsize=12];',
            '  edge [color="#555555", dir=both, arrowsize=0.8];',
        ]
        edges = []
        for label in APPS:
            for model in apps.get_app_config(label).get_models():
                table = model._meta.db_table
                rows = []
                for field in model._meta.concrete_fields:
                    mark = "PK" if field.primary_key else ("FK" if field.is_relation else "")
                    if field.unique and not field.primary_key:
                        mark = (mark + " UQ").strip()
                    if field.is_relation and field.many_to_one:
                        target = field.related_model._meta
                        if target.app_label in APPS and target.db_table not in SKIP_EDGES_TO:
                            tail = "teeodot" if field.null else "tee"
                            edges.append(f'  "{target.db_table}" -> "{table}" [arrowtail={tail}, arrowhead=crow];')
                    if full or mark:
                        rows.append(
                            f'<TR><TD ALIGN="LEFT">{field.column}</TD>'
                            f'<TD ALIGN="LEFT"><FONT COLOR="#7A1F1F">{mark or "&nbsp;&nbsp;"}</FONT></TD></TR>'
                        )
                lines.append(
                    f'  "{table}" [label=<<TABLE BORDER="0" CELLBORDER="1" CELLSPACING="0" CELLPADDING="3" '
                    f'BGCOLOR="{COLOURS[label]}"><TR><TD COLSPAN="2" BGCOLOR="#1F3864">'
                    f'<FONT COLOR="white"><B>{table}</B></FONT></TD></TR>' + "".join(rows) + "</TABLE>>];"
                )
        lines += edges
        for group in RANKS:
            lines.append("  { rank=same; " + "; ".join(f'"{t}"' for t in group) + "; }")
        lines.append("}")
        self.stdout.write("\n".join(lines))
