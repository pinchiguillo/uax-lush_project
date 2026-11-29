"""El manejador de excepciones convierte las colisiones de la base de datos en 409."""
from django.db import OperationalError
from django.test import SimpleTestCase

from common.api import exception_handler


class CollisionTests(SimpleTestCase):
    def handle(self, **cause_attrs):
        exc = OperationalError("boom")
        exc.__cause__ = type("Cause", (Exception,), cause_attrs)()
        return exception_handler(exc, {})

    def test_deadlock_and_serialization_failure_are_409(self):
        for attrs in ({"sqlstate": "40P01"}, {"pgcode": "40001"}):
            response = self.handle(**attrs)
            self.assertEqual(response.status_code, 409)
            self.assertEqual(response.data, {"detail": "La operación ha chocado con otra; vuelve a intentarla."})

    def test_other_operational_errors_keep_the_default(self):
        self.assertIsNone(self.handle(sqlstate="57014"))
