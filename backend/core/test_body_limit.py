"""F6: un usuario registrado no puede mandar un JSON de cualquier tamaño ni escribir sin límite."""
import json
from io import BytesIO
from unittest import mock

from django.test import override_settings
from redis.exceptions import ConnectionError as RedisConnectionError
from rest_framework.test import APITestCase

from accounts.models import User
from common import throttling
from common.errors import PayloadTooLarge
from common.limits import MAX_JSON_BYTES, MAX_MULTIPART_BYTES, BoundedJSONParser
from common.throttling import WriteRateThrottle
from inventory.imports import MAX_ITEMS

MIB = 1024 * 1024


class BodyLimitTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create(username="ana", email="ana@lush.test")
        self.client.force_login(self.user)

    def patch_me(self, body: bytes, content_type="application/json", **extra):
        return self.client.generic("PATCH", "/api/me", data=body, content_type=content_type, **extra)

    def test_a_json_body_over_the_limit_is_413(self):
        # Antes: Django leía los 2 MiB enteros en memoria y solo después contestaba 400 o 200.
        body = json.dumps({"first_name": "a" * (2 * MIB)}).encode()
        response = self.patch_me(body)
        self.assertEqual(response.status_code, 413)
        self.assertIn("detail", response.json())

    def test_a_normal_json_body_still_works(self):
        response = self.patch_me(json.dumps({"first_name": "Ana"}).encode())
        self.assertEqual(response.status_code, 200)
        self.user.refresh_from_db()
        self.assertEqual(self.user.first_name, "Ana")

    def test_the_declared_length_alone_is_enough_to_refuse_without_reading(self):
        # Content-Length enorme y un cuerpo de un byte: se corta por la cabecera, sin leer nada.
        response = self.patch_me(b"{", CONTENT_LENGTH=str(10 * MIB))
        self.assertEqual(response.status_code, 413)

    def test_the_parser_counts_real_bytes_and_does_not_trust_content_length(self):
        # Sin Content-Length (o con uno falso) lo único fiable son los bytes que llegan de verdad.
        stream = BytesIO(b'{"first_name": "' + b"a" * (MAX_JSON_BYTES + 10) + b'"}')
        with self.assertRaises(PayloadTooLarge):
            BoundedJSONParser().parse(stream, "application/json", {})
        small = BoundedJSONParser().parse(BytesIO(b'{"first_name": "Ana"}'), "application/json", {})
        self.assertEqual(small, {"first_name": "Ana"})

    def test_a_multipart_body_has_its_own_larger_limit(self):
        # Las imágenes pesan hasta 2 MB: el límite multipart los admite, el de JSON no.
        self.assertGreater(MAX_MULTIPART_BYTES, 2 * MIB)
        response = self.patch_me(b"x", content_type="multipart/form-data; boundary=b", CONTENT_LENGTH=str(MAX_MULTIPART_BYTES + 1))
        self.assertEqual(response.status_code, 413)

    def test_the_limit_leaves_room_for_the_biggest_import(self):
        # Una importación admite 1000 filas: no puede toparse con el límite de tamaño con datos reales.
        row = {"sku": "S" * 40, "name": "N" * 200, "category": "C" * 80, "warehouse": "W" * 20,
               "location": "L" * 40, "quantity": "99999999999.999", "min_qty": "99999999999.999", "unit_cost": "9999999999.99"}
        self.assertLess(len(json.dumps({"items": [row] * MAX_ITEMS})), MAX_JSON_BYTES)


class WriteThrottleTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create(username="ana", email="ana@lush.test")
        self.client.force_login(self.user)

    def test_writes_are_throttled_but_reads_are_not(self):
        with mock.patch.object(WriteRateThrottle, "rate", "3/min"):
            for _ in range(3):
                self.assertEqual(self.client.patch("/api/me", {"first_name": "A"}, format="json").status_code, 200)
            self.assertEqual(self.client.patch("/api/me", {"first_name": "A"}, format="json").status_code, 429)
            for _ in range(10):
                self.assertEqual(self.client.get("/api/me").status_code, 200)

    def test_each_user_has_their_own_counter(self):
        other = User.objects.create(username="bea", email="bea@lush.test")
        with mock.patch.object(WriteRateThrottle, "rate", "1/min"):
            self.assertEqual(self.client.patch("/api/me", {"first_name": "A"}, format="json").status_code, 200)
            self.assertEqual(self.client.patch("/api/me", {"first_name": "A"}, format="json").status_code, 429)
            self.client.force_login(other)
            self.assertEqual(self.client.patch("/api/me", {"first_name": "B"}, format="json").status_code, 200)

    def test_a_redis_outage_does_not_block_writes(self):
        # La caché de Django no captura los errores de Redis: sin esto, Redis caído tumbaría toda escritura.
        # _skip_until se restaura al salir: si no, el resto de tests quedaría 30 s sin límite.
        with mock.patch.object(throttling, "_skip_until", 0.0):
            with mock.patch("django.core.cache.backends.locmem.LocMemCache.get", side_effect=RedisConnectionError("caído")):
                with self.assertLogs("common.throttling", level="WARNING"):
                    response = self.client.patch("/api/me", {"first_name": "A"}, format="json")
        self.assertEqual(response.status_code, 200)
