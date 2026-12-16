"""Permisos del backoffice: cerrado por defecto y por rol de staff."""
from django.core.exceptions import ImproperlyConfigured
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
        with self.assertRaises(ImproperlyConfigured):
            HasStaffRole("staff:root")

    def test_the_catalog_cannot_be_written(self):
        self.client.force_login(make_staff("admin"))
        self.assertEqual(self.client.post("/api/backoffice/catalog").status_code, 403)


class RoleMatrixTests(APITestCase):
    """Cada escritura con cada rol. Con un uuid inventado, quien tiene permiso llega a 404 (o 400)
    y quien no, se queda en 403: el permiso se comprueba antes de buscar el objeto."""

    ANY = {"support", "billing", "admin"}
    MATRIX = [
        ("patch", "/api/backoffice/me", ANY),
        ("post", "/api/backoffice/organizations", {"admin"}),
        ("post", "/api/backoffice/organizations/{id}/plan", {"billing", "admin"}),
        ("put", "/api/backoffice/organizations/{id}/billing-details", {"billing", "admin"}),
        ("post", "/api/backoffice/organizations/{id}/suspend", {"billing", "admin"}),
        ("post", "/api/backoffice/organizations/{id}/owner-transfer", {"admin"}),
        ("delete", "/api/backoffice/organizations/{id}/owner-transfer", {"admin"}),
        ("post", "/api/backoffice/organizations/{id}/export", {"admin"}),
        ("post", "/api/backoffice/organizations/{id}/notes", ANY),
        *[("post", f"/api/backoffice/people/{{id}}/{name}", {"support", "admin"})
          for name in ("reset-mfa", "close-sessions", "password-reset", "block", "unblock")],
        ("post", "/api/backoffice/invitations/{id}/resend", {"support", "admin"}),
        ("post", "/api/backoffice/legal-change-requests/{id}/approve", {"billing", "admin"}),
        ("post", "/api/backoffice/legal-change-requests/{id}/reject", {"billing", "admin"}),
        ("post", "/api/backoffice/invoices/{id}/retry", {"billing", "admin"}),
        ("post", "/api/backoffice/support-sessions", {"support", "admin"}),
        ("post", "/api/backoffice/support-sessions/{id}/end", {"support", "admin"}),
        ("put", "/api/backoffice/channel-connections/{id}/secret-ref", {"admin"}),
    ]

    def test_each_write_is_open_only_to_its_roles(self):
        from uuid import uuid4

        for role in sorted(self.ANY):
            self.client.force_login(make_staff(role))
            for method, path, allowed in self.MATRIX:
                with self.subTest(role=role, method=method, path=path):
                    status = getattr(self.client, method)(path.format(id=uuid4()), {}, format="json").status_code
                    if role in allowed:
                        # Pasa el permiso y se queda en el objeto inventado o en la validación (nunca un 500).
                        self.assertIn(status, (200, 400, 404))
                    else:
                        self.assertEqual(status, 403)

    def test_the_matrix_covers_every_backoffice_write(self):
        # Una escritura nueva sin fila en la matriz rompe aquí.
        import re

        writes = set()
        for pattern in urls.urlpatterns:
            route = "/api/backoffice/" + re.sub(r"\(\?P<uuid>[^)]*\)", "{id}", str(pattern.pattern)).strip("^$")
            view = pattern.callback
            methods = view.actions if hasattr(view, "actions") else {
                m: m for m in ("post", "put", "patch", "delete") if hasattr(view.view_class, m)}
            writes |= {(method, route) for method in methods if method not in ("get", "head", "options")}
        self.assertEqual(writes, {(method, path) for method, path, _ in self.MATRIX})

    def test_the_client_view_of_a_support_session_is_only_for_support(self):
        # Es una lectura, así que la matriz de escrituras no la cubre.
        from uuid import uuid4

        for role, expected in (("billing", 403), ("support", 404), ("admin", 404)):
            with self.subTest(role=role):
                self.client.force_login(make_staff(role))
                self.assertEqual(self.client.get(f"/api/backoffice/support-sessions/{uuid4()}/client").status_code,
                                 expected)
