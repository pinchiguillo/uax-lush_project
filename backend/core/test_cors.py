"""CORS: solo los orígenes de la lista, con la cabecera X-Organization permitida."""
from django.test import TestCase, override_settings

ORIGIN = "http://localhost:5190"


def preflight(client, origin):
    return client.options(
        "/api/products",
        HTTP_ORIGIN=origin,
        HTTP_ACCESS_CONTROL_REQUEST_METHOD="GET",
        HTTP_ACCESS_CONTROL_REQUEST_HEADERS="authorization,x-organization",
    )


@override_settings(CORS_ALLOWED_ORIGINS=[ORIGIN])
class CorsTests(TestCase):
    def test_cors_preflight_allows_listed_origin_with_x_organization(self):
        response = preflight(self.client, ORIGIN)
        self.assertEqual(response.headers["Access-Control-Allow-Origin"], ORIGIN)
        self.assertIn("x-organization", response.headers["Access-Control-Allow-Headers"])
        self.assertNotIn("Access-Control-Allow-Credentials", response.headers)

    def test_cors_rejects_unlisted_origin(self):
        response = preflight(self.client, "http://evil.test")
        self.assertNotIn("Access-Control-Allow-Origin", response.headers)
