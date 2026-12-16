from io import StringIO

from django.core.management import call_command
from django.test import SimpleTestCase
from rest_framework.test import APITestCase

from common.testing import make_user

from .utils import make_staff


class SchemaTests(SimpleTestCase):
    def test_the_openapi_contract_is_valid_and_has_no_warnings(self):
        # --fail-on-warn: una vista sin tipos claros rompe aquí y no en el cliente generado.
        call_command("spectacular", "--validate", "--fail-on-warn", stdout=StringIO())


class SchemaEndpointTests(APITestCase):
    def test_the_schema_needs_a_token_and_describes_the_bearer(self):
        self.assertEqual(self.client.get("/api/schema").status_code, 401)
        self.client.force_login(make_staff())
        response = self.client.get("/api/schema?format=json")
        self.assertEqual(response.status_code, 200)
        schema = response.json()
        self.assertIn("/api/backoffice/me", schema["paths"])
        self.assertNotIn("/health", schema["paths"])
        self.assertEqual(schema["components"]["securitySchemes"]["cognitoBearer"]["scheme"], "bearer")

    def test_a_client_person_gets_the_schema_without_the_backoffice(self):
        self.client.force_login(make_user("cliente"))
        paths = self.client.get("/api/schema?format=json").json()["paths"]
        self.assertIn("/api/warehouses", paths)
        self.assertFalse([path for path in paths if path.startswith("/api/backoffice/")])
        # La siguiente petición, de staff, vuelve a recibir el contrato entero.
        self.client.force_login(make_staff())
        self.assertIn("/api/backoffice/me", self.client.get("/api/schema?format=json").json()["paths"])
