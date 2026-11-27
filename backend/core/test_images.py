"""Logo y foto de producto: validación por contenido, permisos antes de guardar y borrado del anterior."""
import io
from unittest import mock

from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from PIL import Image
from rest_framework.test import APITestCase

from audit.models import AuditLog
from common.images import replace_image
from common.testing import make_member, make_organization, make_product, make_user
from organizations.models import OrgRole

MEMORY = override_settings(STORAGES={
    "default": {"BACKEND": "django.core.files.storage.InMemoryStorage"},
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
})


def image_file(fmt="PNG", size=(4, 4), name="x.png"):
    buffer = io.BytesIO()
    Image.new("RGB", size).save(buffer, fmt)
    return SimpleUploadedFile(name, buffer.getvalue(), content_type="image/png")


def stored():
    names = []
    for directory in ("logos", "products"):
        try:
            names += [f"{directory}/{n}" for n in default_storage.listdir(directory)[1]]
        except FileNotFoundError:
            pass
    return names


@MEMORY
class ImageTests(APITestCase):
    def setUp(self):
        # El almacenamiento en memoria se comparte entre tests.
        for name in stored():
            default_storage.delete(name)
        self.org = make_organization()
        self.user = make_user()
        self.member = make_member(self.user, self.org, OrgRole.ADMINISTRATOR)
        self.product = make_product(organization=self.org)
        self.client.force_login(self.user)
        self.client.credentials(HTTP_X_ORGANIZATION=str(self.org.uuid))
        self.logo_path = f"/api/organizations/{self.org.uuid}/logo"
        self.image_path = f"/api/products/{self.product.uuid}/image"

    def put(self, path, upload):
        return self.client.put(path, {"file": upload} if upload else {}, format="multipart")

    def test_png_jpeg_webp_are_accepted_and_keyed_by_uuid(self):
        for fmt, ext in (("PNG", "png"), ("JPEG", "jpg"), ("WEBP", "webp")):
            with self.subTest(fmt=fmt):
                # El nombre del cliente miente a propósito: manda el formato detectado.
                response = self.put(self.logo_path, image_file(fmt, name="evil.exe"))
                self.assertEqual(response.status_code, 200, response.content)
                self.org.refresh_from_db()
                self.assertRegex(self.org.logo.name, rf"^logos/[0-9a-f]{{32}}\.{ext}$")
                self.assertTrue(default_storage.exists(self.org.logo.name))
        response = self.put(self.image_path, image_file())
        self.assertEqual(response.status_code, 200)
        self.product.refresh_from_db()
        self.assertRegex(self.product.image.name, r"^products/[0-9a-f]{32}\.png$")
        self.assertTrue(AuditLog.objects.filter(action="product.image.update", target_ref=str(self.product.uuid)).exists())
        self.assertTrue(AuditLog.objects.filter(action="organization.logo.update").exists())

    def test_svg_text_and_renamed_exe_are_400(self):
        bad = {
            "svg": b'<svg xmlns="http://www.w3.org/2000/svg"/>',
            "text": b"hello",
            "exe": b"MZ" + b"\x00" * 64,
        }
        for label, content in bad.items():
            with self.subTest(label=label):
                upload = SimpleUploadedFile("x.png", content, content_type="image/png")
                response = self.put(self.logo_path, upload)
                self.assertEqual(response.status_code, 400)
                self.assertIn("file", response.json())
        gif = io.BytesIO()
        Image.new("RGB", (2, 2)).save(gif, "GIF")
        response = self.put(self.logo_path, SimpleUploadedFile("x.png", gif.getvalue(), content_type="image/png"))
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.put(self.logo_path, None).status_code, 400)
        self.assertEqual(stored(), [])

    def test_over_2mb_or_over_4096px_is_400(self):
        big = SimpleUploadedFile("x.png", b"\x89PNG" + b"0" * (2 * 1024 * 1024), content_type="image/png")
        self.assertEqual(self.put(self.logo_path, big).status_code, 400)
        self.assertEqual(self.put(self.logo_path, image_file(size=(4097, 1))).status_code, 400)
        self.assertEqual(self.put(self.logo_path, image_file(size=(4096, 1))).status_code, 200)

    def test_replacing_deletes_previous_file(self):
        with self.captureOnCommitCallbacks(execute=True) as first:
            self.put(self.image_path, image_file())
        self.assertEqual(first, [])  # sin fichero previo no hay nada que borrar
        self.product.refresh_from_db()
        old = self.product.image.name
        with self.captureOnCommitCallbacks(execute=True):
            self.put(self.image_path, image_file())
        self.product.refresh_from_db()
        self.assertNotEqual(self.product.image.name, old)
        self.assertFalse(default_storage.exists(old))
        self.assertTrue(default_storage.exists(self.product.image.name))
        current = self.product.image.name
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.delete(self.image_path)
        self.assertEqual(response.status_code, 204)
        self.product.refresh_from_db()
        self.assertFalse(self.product.image)
        self.assertFalse(default_storage.exists(current))
        self.assertTrue(AuditLog.objects.filter(action="product.image.delete").exists())

    def test_viewer_cannot_upload(self):
        self.member.role = OrgRole.VIEWER
        self.member.save()
        self.assertEqual(self.put(self.image_path, image_file()).status_code, 403)
        # En la organización el rol mínimo es ADMINISTRATOR: un MANAGER tampoco.
        self.member.role = OrgRole.MANAGER
        self.member.save()
        self.assertEqual(self.put(self.logo_path, image_file()).status_code, 403)
        self.assertEqual(self.client.delete(self.logo_path).status_code, 403)
        self.assertEqual(stored(), [])
        # Quien no es miembro no ve la organización.
        stranger = make_organization("Other")
        self.assertEqual(self.put(f"/api/organizations/{stranger.uuid}/logo", image_file()).status_code, 404)
        self.assertEqual(stored(), [])

    def test_url_is_signed(self):
        default_storage.save("products/a.png", ContentFile(b"x"))
        self.product.image = "products/a.png"
        self.product.save()
        with mock.patch("catalog.api.signed_url", return_value="https://signed/p") as sign:
            body = self.client.get(f"/api/products/{self.product.uuid}").json()
        self.assertEqual(body["image_url"], "https://signed/p")
        sign.assert_called_with("products/a.png")
        self.org.logo = "logos/a.png"
        self.org.save()
        with mock.patch("organizations.api.signed_url", return_value="https://signed/l"):
            body = self.client.get(f"/api/organizations/{self.org.uuid}").json()
        self.assertEqual(body["logo_url"], "https://signed/l")
        other = make_product("SKU-2", organization=self.org)
        self.assertIsNone(self.client.get(f"/api/products/{other.uuid}").json()["image_url"])

    def test_unit_cost_cannot_be_negative(self):
        response = self.client.patch(f"/api/products/{self.product.uuid}", {"unit_cost": "-1"}, format="json")
        self.assertEqual(response.status_code, 400)
        response = self.client.patch(f"/api/products/{self.product.uuid}", {"unit_cost": "2.50"}, format="json")
        self.assertEqual(response.json()["unit_cost"], "2.50")

    def test_content_type_is_set_from_detected_format(self):
        upload = image_file()
        upload.content_type = "text/html"
        with mock.patch.object(default_storage, "save", wraps=default_storage.save) as save:
            self.assertEqual(self.put(self.image_path, upload).status_code, 200)
        self.assertEqual(save.call_args.args[1].content_type, "image/png")

    def test_other_organization_product_is_404_and_stores_nothing(self):
        other = make_product("SKU-9", organization=make_organization("Other"))
        self.assertEqual(self.put(f"/api/products/{other.uuid}/image", image_file()).status_code, 404)
        self.assertEqual(stored(), [])

    def test_product_image_put_delete_of_other_org_is_404(self):
        other = make_product("SKU-9", organization=make_organization("Other"))
        other.image = default_storage.save("products/theirs.png", ContentFile(b"x"))
        other.save()
        path = f"/api/products/{other.uuid}/image"
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.put(path, image_file()).status_code, 404)
            self.assertEqual(self.client.delete(path).status_code, 404)
        other.refresh_from_db()
        self.assertEqual(other.image.name, "products/theirs.png")
        self.assertEqual(stored(), ["products/theirs.png"])

    def test_logo_delete_is_204_removes_file_and_audits(self):
        self.put(self.logo_path, image_file())
        self.org.refresh_from_db()
        name = self.org.logo.name
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.client.delete(self.logo_path).status_code, 204)
        self.org.refresh_from_db()
        self.assertFalse(self.org.logo)
        self.assertFalse(default_storage.exists(name))
        self.assertTrue(AuditLog.objects.filter(action="organization.logo.delete").exists())

    def test_deleting_a_product_deletes_its_image(self):
        self.put(self.image_path, image_file())
        self.product.refresh_from_db()
        name = self.product.image.name
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.client.delete(f"/api/products/{self.product.uuid}").status_code, 204)
        self.assertFalse(default_storage.exists(name))

    def test_failed_transaction_removes_the_new_image(self):
        with mock.patch.object(type(self.product), "save", side_effect=RuntimeError("boom")):
            with self.assertRaises(RuntimeError):
                replace_image(self.product, "image", image_file(), "products")
        self.assertEqual(stored(), [])

    def test_organization_itself_cannot_be_put_or_deleted(self):
        path = f"/api/organizations/{self.org.uuid}"
        for role in (OrgRole.ADMINISTRATOR, OrgRole.VIEWER):
            self.member.role = role
            self.member.save()
            self.assertEqual(self.client.delete(path).status_code, 405)
            self.assertEqual(self.client.put(path, {"name": "X"}, format="json").status_code, 405)
        self.assertTrue(type(self.org).objects.filter(pk=self.org.pk).exists())
