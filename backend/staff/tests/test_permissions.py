"""Permisos del backoffice: cerrado por defecto y por rol de staff."""
from rest_framework.test import APITestCase

from common.permissions import HasStaffRole, IsStaff
from common.testing import make_user
from core.test_api import api_routes
from staff import urls

from .utils import make_staff

METHODS = ("get", "post", "put", "patch", "delete")


def backoffice_routes():
    return [path for path in api_routes() if path.startswith("/api/backoffice/")]


class ClosedByDefaultTests(APITestCase):
    def test_the_walk_finds_the_backoffice_routes(self):
        self.assertIn("/api/backoffice/me", backoffice_routes())

    def test_an_anonymous_request_is_a_401(self):
        for path in backoffice_routes():
            for method in METHODS:
                with self.subTest(path=path, method=method):
                    self.assertEqual(getattr(self.client, method)(path).status_code, 401)

    def test_a_user_without_a_staff_role_is_a_403(self):
        self.client.force_login(make_user("cliente"))
        for path in backoffice_routes():
            for method in METHODS:
                with self.subTest(path=path, method=method):
                    self.assertEqual(getattr(self.client, method)(path).status_code, 403)

    def test_every_backoffice_view_starts_from_the_staff_permission(self):
        # Una vista que no herede de las bases del backoffice quedaría con solo IsAuthenticated.
        for pattern in urls.urlpatterns:
            view = pattern.callback
            cls = getattr(view, "cls", None) or view.view_class
            with self.subTest(view=cls.__name__):
                self.assertIn(IsStaff, cls.permission_classes)


class RoleTests(APITestCase):
    def test_reads_are_open_to_any_staff_role(self):
        for role in ("support", "billing", "admin"):
            with self.subTest(role=role):
                self.client.force_login(make_staff(role))
                self.assertEqual(self.client.get("/api/backoffice/me").status_code, 200)
                self.assertEqual(self.client.get("/api/backoffice/catalog").status_code, 200)

    def test_a_write_needs_its_role_and_admin_always_passes(self):
        billing_only = HasStaffRole("staff:billing")()
        request = type("Request", (), {})
        for role, allowed in (("support", False), ("billing", True), ("admin", True)):
            with self.subTest(role=role):
                request.user = make_staff(role)
                self.assertEqual(billing_only.has_permission(request, None), allowed)

    def test_is_staff_alone_never_allows_a_write(self):
        request = type("Request", (), {"user": make_staff("admin"), "method": "POST"})
        self.assertFalse(IsStaff().has_permission(request, None))

    def test_an_unknown_role_is_a_programming_error(self):
        with self.assertRaises(AssertionError):
            HasStaffRole("staff:root")

    def test_the_catalog_cannot_be_written(self):
        self.client.force_login(make_staff("admin"))
        self.assertEqual(self.client.post("/api/backoffice/catalog").status_code, 403)
