"""Capa HTTP del módulo de cuentas."""
from rest_framework.routers import SimpleRouter

from common.api import UuidReadOnlyViewSet, UuidSerializer

from .models import User


class UserSerializer(UuidSerializer):
    # Solo lo imprescindible. Las altas, las contraseñas y los roles son del módulo de autenticación.
    class Meta:
        model = User
        fields = ["uuid", "username", "first_name", "last_name"]


class UserViewSet(UuidReadOnlyViewSet):
    queryset = User.objects.order_by("username")
    serializer_class = UserSerializer


router = SimpleRouter(trailing_slash=False)
router.register("users", UserViewSet)
