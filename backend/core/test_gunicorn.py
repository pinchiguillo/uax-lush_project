"""F11: gunicorn de producción aguanta clientes lentos y Django fija sus límites de subida."""
import runpy
from pathlib import Path

from django.conf import settings
from django.test import SimpleTestCase

CONFIG = Path(__file__).resolve().parent.parent / "gunicorn.conf.py"
ALB_IDLE_TIMEOUT = 60  # infrastructure/terraform/alb.tf


class GunicornConfigTests(SimpleTestCase):
    def load(self):
        self.assertTrue(CONFIG.exists(), "falta backend/gunicorn.conf.py")
        return runpy.run_path(str(CONFIG))

    def test_workers_use_threads_so_a_slow_client_does_not_hold_a_whole_worker(self):
        # Con workers síncronos, cada cliente lento ocupa un worker entero: 3 clientes tumban la tarea.
        conf = self.load()
        self.assertEqual(conf["worker_class"], "gthread")
        self.assertGreater(conf["threads"], 1)

    def test_timeouts_are_explicit_and_below_the_load_balancer(self):
        conf = self.load()
        self.assertLessEqual(conf["timeout"], 30)
        self.assertLessEqual(conf["graceful_timeout"], 30)
        # Si gunicorn cerrase la conexión antes que el ALB, este reutilizaría una conexión muerta (502).
        self.assertGreater(conf["keepalive"], ALB_IDLE_TIMEOUT)

    def test_request_line_and_headers_are_capped(self):
        conf = self.load()
        self.assertLessEqual(conf["limit_request_line"], 4094)
        self.assertLessEqual(conf["limit_request_field_size"], 8190)
        self.assertLessEqual(conf["limit_request_fields"], 100)


class UploadLimitSettingsTests(SimpleTestCase):
    def test_upload_limits_are_set_explicitly_in_settings(self):
        # Más estrictos que los 2,5 MB por defecto de Django. Las imágenes pesan hasta 2 MB.
        self.assertLessEqual(settings.DATA_UPLOAD_MAX_MEMORY_SIZE, 1024 * 1024)
        self.assertLessEqual(settings.FILE_UPLOAD_MAX_MEMORY_SIZE, 3 * 1024 * 1024)
