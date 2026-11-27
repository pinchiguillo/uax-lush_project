from django.test import override_settings
from rest_framework.test import APITestCase

from staff.models import StaffPreferences
from staff.plans import PLANS, PROVINCES

from .utils import make_staff


class MeTests(APITestCase):
    def setUp(self):
        self.user = make_staff("billing", first_name="Irene", last_name="Campos", email="irene@example.com")
        self.client.force_login(self.user)

    def test_me_shows_who_is_signed_in_with_roles_and_default_preferences(self):
        body = self.client.get("/api/backoffice/me").json()
        self.assertEqual(body, {
            "uuid": str(self.user.uuid), "name": "Irene Campos", "email": "irene@example.com",
            "roles": ["staff:billing"],
            "preferences": {"theme": "light", "search_organizations": True, "search_people": True,
                            "search_invoices": True},
        })
        self.assertFalse(StaffPreferences.objects.exists())  # leer no crea filas

    def test_preferences_change_partially_and_persist(self):
        response = self.client.patch("/api/backoffice/me", {"preferences": {"theme": "dark"}}, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        self.client.patch("/api/backoffice/me", {"preferences": {"search_people": False}}, format="json")
        prefs = self.client.get("/api/backoffice/me").json()["preferences"]
        self.assertEqual((prefs["theme"], prefs["search_people"], prefs["search_invoices"]), ("dark", False, True))

    def test_a_body_that_is_not_an_object_is_a_400(self):
        self.assertEqual(self.client.patch("/api/backoffice/me", [1], format="json").status_code, 400)

    def test_an_unknown_theme_is_a_400_on_its_field(self):
        response = self.client.patch("/api/backoffice/me", {"preferences": {"theme": "pink"}}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("theme", response.json())


class CatalogTests(APITestCase):
    def test_the_catalog_has_plans_provinces_terms_and_account_managers(self):
        manager = make_staff("admin", first_name="Óscar", last_name="Pita")
        make_staff("support", is_active=False)  # un staff dado de baja no gestiona cuentas
        self.client.force_login(manager)
        body = self.client.get("/api/backoffice/catalog").json()
        self.assertEqual([p["code"] for p in body["plans"]], list(PLANS))
        self.assertEqual(body["plans"][0], {"code": "BASIC", "warehouses": 1, "people": 5, "price": 49})
        self.assertEqual(len(body["provinces"]), len(PROVINCES))
        self.assertEqual((body["trial_days"], body["owner_transfer_days"], body["support_minutes"]), (14, 7, [15, 30, 60]))
        self.assertEqual([m["name"] for m in body["account_managers"]], ["Óscar Pita"])
