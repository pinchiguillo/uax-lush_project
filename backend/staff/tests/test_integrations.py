from rest_framework.test import APITestCase

from audit.models import AuditLog
from common.testing import make_organization
from integrations.models import ChannelConnection

from .utils import make_staff


class SecretRefTests(APITestCase):
    def setUp(self):
        self.client.force_login(make_staff("admin"))
        self.org = make_organization("Acme")
        self.connection = ChannelConnection.objects.create(organization=self.org, kind="ESHOP", platform="shopify",
                                                           secret_ref="")
        self.url = f"/api/backoffice/channel-connections/{self.connection.uuid}/secret-ref"

    def put(self, secret_ref, reason="alta de la tienda"):
        return self.client.put(self.url, {"secret_ref": secret_ref, "reason": reason}, format="json")

    def test_admin_sets_the_secret_reference_and_it_is_audited_without_its_name(self):
        rows = self.client.get(f"/api/backoffice/channel-connections?organization={self.org.uuid}").json()["results"]
        self.assertEqual([r["platform"] for r in rows], ["shopify"])
        response = self.put("CHANNEL_SECRET_ACME_SHOPIFY")
        self.assertEqual((response.status_code, response.json()["secret_ref"]), (200, "CHANNEL_SECRET_ACME_SHOPIFY"))
        entry = AuditLog.objects.get()
        self.assertEqual((entry.action, entry.target_ref, entry.reason),
                         ("account.channel_secret_set", str(self.connection.uuid), "alta de la tienda"))

    def test_only_channel_variables_can_be_referenced(self):
        # Sin el prefijo, la integración podría llevarse un secreto de la propia API.
        for value in ("POSTGRES_PASSWORD", "DJANGO_SECRET_KEY", "CHANNEL_SECRET_", "channel_secret_x"):
            with self.subTest(value=value):
                response = self.put(value)
                self.assertEqual((response.status_code, list(response.json())), (400, ["secret_ref"]))
        self.assertEqual(self.put("CHANNEL_SECRET_X", reason="").status_code, 400)
        self.assertEqual(ChannelConnection.objects.get().secret_ref, "")

    def test_only_admin_sets_it(self):
        self.client.force_login(make_staff("support"))
        self.assertEqual(self.put("CHANNEL_SECRET_X").status_code, 403)
