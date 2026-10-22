from rest_framework.test import APITestCase

from common.testing import make_location, make_product, make_user, make_warehouse


class StockEntryApiTests(APITestCase):
    url = "/api/stock/entries"

    def setUp(self):
        self.wh = make_warehouse()
        self.loc = make_location(self.wh, "WH1-A-01")
        make_product()
        self.body = {"warehouse": "WH1", "location": "WH1-A-01", "sku": "SKU-1", "quantity": "12.500"}

    def test_requires_authentication(self):
        self.assertEqual(self.client.post(self.url, self.body, format="json").status_code, 403)

    def test_creates_the_entry(self):
        self.client.force_authenticate(make_user())
        response = self.client.post(self.url, self.body, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertIn("movement", response.json())

    def test_unknown_sku_is_a_validation_error(self):
        self.client.force_authenticate(make_user())
        response = self.client.post(self.url, {**self.body, "sku": "NOPE"}, format="json")
        self.assertEqual(response.status_code, 400)

    def test_blocked_location_is_a_conflict(self):
        user = make_user()
        self.loc.block("Damaged", user)
        self.client.force_authenticate(user)
        response = self.client.post(self.url, self.body, format="json")
        self.assertEqual((response.status_code, response.json()["code"]), (409, "LocationBlocked"))
