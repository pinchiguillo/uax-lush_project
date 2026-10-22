"""Checks the dependency rules between the modules of the backend.

The tests read the import statements of every source file, so a rule that is broken
fails the build in ``make tests`` even if the code still works.
"""
from django.test import SimpleTestCase

from .architecture import BASE, CORE_DOMAIN, MODULES, OBSERVERS, root, violations


class ArchitectureTests(SimpleTestCase):
    def test_the_domain_does_not_know_its_observers(self):
        """Alerts, integrations and audit listen to the domain, never the other way round."""
        def rule(module, path, name):
            return module in CORE_DOMAIN | {"common"} and root(name) in OBSERVERS

        self.assertEqual(violations(rule), [])

    def test_base_modules_do_not_depend_on_the_modules_built_on_them(self):
        def rule(module, path, name):
            return module in BASE and root(name) in {"inventory", "orders"} | OBSERVERS

        self.assertEqual(violations(rule), [])

    def test_inventory_does_not_depend_on_orders(self):
        def rule(module, path, name):
            return module == "inventory" and root(name) == "orders"

        self.assertEqual(violations(rule), [])

    def test_only_the_api_layer_uses_the_web_framework(self):
        def rule(module, path, name):
            return path.name != "api.py" and (name.startswith("rest_framework") or name.startswith("django.http"))

        self.assertEqual(violations(rule), [])

    def test_models_and_services_do_not_import_the_api_layer(self):
        def rule(module, path, name):
            return name.endswith(".api") or name == "api"

        self.assertEqual(violations(rule), [])

    def test_connectors_are_independent_of_django_and_of_the_domain(self):
        def rule(module, path, name):
            return "connectors" in path.parts and (root(name) == "django" or root(name) in CORE_DOMAIN | {"alerts", "audit"})

        self.assertEqual(violations(rule), [])

    def test_modules_use_other_modules_only_through_their_public_files(self):
        """No module reaches into the handlers or the states of another one."""
        def rule(module, path, name):
            parts = name.split(".")
            return root(name) in MODULES and root(name) != module and len(parts) > 1 and parts[1] in ("handlers", "states")

        self.assertEqual(violations(rule), [])
